using System.Diagnostics;
using System.Runtime.InteropServices;
using BaleDay.Desktop.Bridge;
using BaleDay.Desktop.Storage;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BaleDay.Desktop;

/// <summary>
/// تنها پنجرهٔ برنامه: WebView قفل‌شده روی صفحه‌های خودمان، پل ذخیره، و بسته شدنی که اول صبر می‌کند همه‌چیز بنشیند.
/// </summary>
internal sealed class MainForm : Form
{
    /// <summary>ویندوز هنگام خاموش شدن به هر برنامه ۵ ثانیه می‌دهد؛ کمتر از آن تمام می‌کنیم.</summary>
    private static readonly TimeSpan ShutdownBudget = TimeSpan.FromSeconds(4);
    private static readonly TimeSpan CloseBudget = TimeSpan.FromSeconds(10);

    /// <summary>
    /// «همه‌چیز نوشته شد؟» از دید صفحه. پنهان شدن صفحه <c>visibilitychange</c> واقعی می‌فرستد و صفحه همان‌جا flush می‌کند؛ پس
    /// تا پنهان نشده جواب «نه» است. شمارنده را storage/desktop.ts می‌گذارد.
    /// </summary>
    private const string IdleScript = "document.visibilityState === 'hidden' && !(window.__baledayPending && window.__baledayPending())";

    private const int WmEndSession = 0x16;

    private readonly AppPaths _paths;
    private readonly BridgeDispatcher _bridge;
    private readonly BackupCopies _backups;
    private readonly WebAssets _assets;
    private readonly AppLog _log;
    private readonly Label _notice;
    private readonly Queue<long> _crashes = new();

    private WebView2? _web;
    private Task<bool>? _flush;
    private bool _readyToClose;

    public MainForm(AppPaths paths, BridgeDispatcher bridge, BackupCopies backups, WebAssets assets, AppLog log)
    {
        (_paths, _bridge, _backups, _assets, _log) = (paths, bridge, backups, assets, log);
        Text = Dialogs.Title;
        using (var icon = typeof(MainForm).Assembly.GetManifestResourceStream("app.ico"))
            if (icon is not null)
                Icon = new Icon(icon);
        AutoScaleMode = AutoScaleMode.Dpi;
        BackColor = Color.FromArgb(0xFB, 0xF9, 0xF5);
        MinimumSize = new Size(480, 480);
        Size = new Size(1200, 800);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;

        // زیر WebView است؛ فقط پیش از بالا آمدن صفحه و هنگام بستن دیده می‌شود
        _notice = new Label
        {
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
            RightToLeft = RightToLeft.Yes,
            Font = new Font("Segoe UI", 20f),
            ForeColor = Color.FromArgb(0x6B, 0x00, 0x08),
            Text = "دفتر باز می‌شود…",
        };
        Controls.Add(_notice);
    }

    /// <summary>از هر نخی صدا زده می‌شود (اجرای دوم برنامه).</summary>
    public void BringForward()
    {
        if (!IsHandleCreated || IsDisposed)
            return;
        BeginInvoke(() =>
        {
            if (WindowState == FormWindowState.Minimized)
                WindowState = FormWindowState.Maximized;
            Activate();
            SetForegroundWindow(Handle);
        });
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        if (!_assets.HasStartPage)
        {
            Dialogs.Error("این نسخهٔ برنامه ناقص ساخته شده و صفحه‌ای در آن نیست.");
            _readyToClose = true;
            Close();
            return;
        }

        await StartWebView();
    }

    private async Task StartWebView()
    {
        try
        {
            try
            {
                await CreateWebView(_paths.WebView);
            }
            catch (Exception first) when (first is COMException or IOException or UnauthorizedAccessException or InvalidOperationException)
            {
                // پوشهٔ کار مرورگر (نه دفتر) ممکن است خراب یا هنوز دست برنامهٔ قبلی باشد؛ یک پوشهٔ تازه راه را باز می‌کند
                _log.Write("WebView باز نشد؛ با پوشهٔ تازه", first);
                await CreateWebView($"{_paths.WebView}-{DateTime.Now:yyyyMMddHHmmss}");
            }
        }
        catch (Exception e)
        {
            _log.Write("WebView باز نشد", e);
            _notice.Text = "صفحهٔ دفتر باز نشد. برنامه را ببندید و دوباره باز کنید.";
            Dialogs.Error($"صفحهٔ دفتر باز نشد. دستگاه را یک بار خاموش و روشن کنید و دوباره امتحان کنید.\nهر چه قبلاً ثبت شده سر جایش است.\n\nفایل گزارش:\n{_log.FilePath}");
        }
    }

    private async Task CreateWebView(string userData)
    {
        DisposeWebView();
        // گزارش خرابی مرورگر به مایکروسافت فرستاده نشود؛ برنامه هیچ کاری با شبکه ندارد
        var options = new CoreWebView2EnvironmentOptions { Language = "fa", IsCustomCrashReportingEnabled = true };
        var environment = await CoreWebView2Environment.CreateAsync(null, userData, options);
        var web = new WebView2 { Dock = DockStyle.Fill, AllowExternalDrop = false, DefaultBackgroundColor = BackColor };
        _web = web;
        Controls.Add(web);
        web.BringToFront();
        await web.EnsureCoreWebView2Async(environment);

        var core = web.CoreWebView2;
        Lock(core.Settings);
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) => Serve(core, e);
        core.WebMessageReceived += OnMessage;
        core.NavigationStarting += OnNavigationStarting;
        core.FrameNavigationStarting += (_, e) => e.Cancel = true;
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            if (e.IsUserInitiated)
                OpenInBrowser(e.Uri);
        };
        core.PermissionRequested += (_, e) =>
        {
            // فقط دوربین، برای عکس فرش؛ میکروفون و بقیه هیچ‌وقت
            e.State = e.PermissionKind == CoreWebView2PermissionKind.Camera && WebAssets.IsOurs(e.Uri)
                ? CoreWebView2PermissionState.Allow
                : CoreWebView2PermissionState.Deny;
        };
        core.DownloadStarting += (_, e) => e.Cancel = true;
        core.ProcessFailed += OnProcessFailed;
        core.NavigationCompleted += (_, e) => _log.Write(e.IsSuccess ? "صفحه باز شد" : $"صفحه باز نشد: {e.WebErrorStatus}");
        core.Navigate(WebAssets.StartPage);
        web.Focus();
    }

    private static void Lock(CoreWebView2Settings settings)
    {
#if !DEBUG
        settings.AreDevToolsEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        // F5 و Ctrl+R و Alt+چپ و Ctrl+P؛ کپی و چسباندن سر جایشان می‌مانند
        settings.AreBrowserAcceleratorKeysEnabled = false;
#endif
        settings.AreHostObjectsAllowed = false;
        settings.IsZoomControlEnabled = false;
        settings.IsPinchZoomEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsReputationCheckingRequired = false;
    }

    private void Serve(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs e)
    {
        // blob و data را خود صفحه می‌سازد و به شبکه نمی‌روند
        if (!e.Request.Uri.StartsWith("http", StringComparison.OrdinalIgnoreCase) && !e.Request.Uri.StartsWith("ws", StringComparison.OrdinalIgnoreCase))
            return;
        e.Response = _assets.Find(e.Request.Uri) is { } found
            ? core.Environment.CreateWebResourceResponse(found.Content, 200, "OK", found.Headers)
            : core.Environment.CreateWebResourceResponse(null, 404, "Not Found", "Content-Type: text/plain");
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (WebAssets.IsOurs(e.Uri))
            return;
        e.Cancel = true;
        if (e.IsUserInitiated)
            OpenInBrowser(e.Uri);
    }

    private void OpenInBrowser(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") || WebAssets.IsOurs(url))
            return;
        try
        {
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true })?.Dispose();
        }
        catch (Exception e)
        {
            _log.Write("مرورگر باز نشد", e);
        }
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            if (!WebAssets.IsOurs(e.Source))
            {
                _log.Write("پیام از نشانی ناشناس رد شد");
                return;
            }

            var reply = await _bridge.HandleAsync(e.WebMessageAsJson);
            if (reply is not null)
                ((CoreWebView2)sender!).PostWebMessageAsJson(reply);
        }
        catch (Exception error)
        {
            // صفحه در این فاصله از نو بار شده یا بسته شده؛ کار پل انجام شده و فقط پاسخش گیرنده ندارد
            _log.Write("پاسخ به صفحه نرسید", error);
        }
    }

    /// <summary>
    /// هر چه ثبت شده روی دیسک است، پس خراب شدن مرورگر فقط یعنی دوباره باز کردن صفحه. اگر پشت هم خراب شود دست نگه می‌داریم.
    /// </summary>
    private void OnProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        _log.Write($"خرابی مرورگر: {e.ProcessFailedKind}، {e.Reason}، کد {e.ExitCode}");
        var browserGone = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited;
        if (!browserGone && e.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited)
            return;
        if (_flush is not null || IsDisposed)
            return;

        var now = Environment.TickCount64;
        while (_crashes.TryPeek(out var old) && now - old > 60_000)
            _crashes.Dequeue();
        _crashes.Enqueue(now);
        if (_crashes.Count > 5)
        {
            BeginInvoke(() => Dialogs.Error("صفحهٔ دفتر چند بار پشت هم بسته شد. برنامه را ببندید و دوباره باز کنید؛ هر چه ثبت شده سر جایش است."));
            return;
        }

        // بیرون از خود رویداد، چون WebView اجازه نمی‌دهد داخل رویدادش بسته یا از نو ساخته شود
        BeginInvoke(async () =>
        {
            if (browserGone)
                await StartWebView();
            else
                _web?.CoreWebView2?.Navigate(WebAssets.StartPage);
        });
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (_readyToClose)
            return;

        if (e.CloseReason == CloseReason.WindowsShutDown)
        {
            // اینجا نمی‌شود «بعداً» بست: ویندوز جواب همین پیام را می‌خواهد، پس همین‌جا پیام‌ها را می‌چرخانیم تا ذخیره تمام شود
            ShutdownBlockReasonCreate(Handle, "دفتر عدل‌بندی در حال ذخیره است…");
            var saved = _flush ??= FlushAsync(ShutdownBudget);
            var clock = Stopwatch.StartNew();
            while (!saved.IsCompleted && clock.Elapsed < ShutdownBudget + TimeSpan.FromMilliseconds(500))
            {
                Application.DoEvents();
                Thread.Sleep(5);
            }

            _log.Write($"خاموش شدن ویندوز؛ ذخیره {(saved.IsCompletedSuccessfully && saved.Result ? "کامل" : "ناتمام")}");
            ShutdownBlockReasonDestroy(Handle);
            e.Cancel = false;
            return;
        }

        e.Cancel = true;
        if (_flush is null)
            _ = CloseAfterFlush();
    }

    private async Task CloseAfterFlush()
    {
        _flush = FlushAsync(CloseBudget);
        if (!await _flush
            && !Dialogs.Ask(this, "آخرین تغییرها هنوز روی دیسک ننشسته است.\nاگر ببندید ممکن است آخرین ردیف‌ها گم شوند.\n\nبا این حال بسته شود؟"))
        {
            StayOpen();
            return;
        }

        _readyToClose = true;
        Close();
    }

    private void StayOpen()
    {
        _flush = null;
        if (_web is not null)
            _web.Visible = true;
    }

    /// <summary>صفحه را وادار به نوشتن می‌کند و صبر می‌کند تا هم صفحه و هم صف دیسک خالی شوند.</summary>
    /// <returns><c>false</c> یعنی وقت تمام شد یا آخرین ذخیره خطا داد.</returns>
    private async Task<bool> FlushAsync(TimeSpan budget)
    {
        try
        {
            _notice.Text = "در حال ذخیره…";
            if (_web is not null)
                _web.Visible = false;

            var clock = Stopwatch.StartNew();
            var calm = 0;
            while (calm < 2 && clock.Elapsed < budget)
            {
                calm = await PageIsIdle() && _bridge.Pending == 0 ? calm + 1 : 0;
                await Task.Delay(30);
            }

            var left = budget - clock.Elapsed;
            await _backups.FlushAsync(left > TimeSpan.FromSeconds(2) ? TimeSpan.FromSeconds(2) : left > TimeSpan.Zero ? left : TimeSpan.Zero);

            return calm >= 2 && !_bridge.LastSaveFailed;
        }
        catch (Exception e)
        {
            _log.Write("ذخیرهٔ پیش از بستن نشد", e);
            return false;
        }
    }

    /// <summary>صفحه‌ای که نیست یا از کار افتاده چیزی برای نوشتن ندارد؛ نباید جلوی بستن را بگیرد.</summary>
    private async Task<bool> PageIsIdle()
    {
        if (_web?.CoreWebView2 is not { } core || !WebAssets.IsOurs(core.Source))
            return true;
        try
        {
            var answer = core.ExecuteScriptAsync(IdleScript);
            return await Task.WhenAny(answer, Task.Delay(1000)) == answer && await answer == "true";
        }
        catch (Exception e) when (e is COMException or InvalidOperationException)
        {
            return true;
        }
    }

    protected override void WndProc(ref Message m)
    {
        // برنامهٔ دیگری خاموش شدن ویندوز را لغو کرد: صفحه را برگردان و بستن بعدی دوباره باید ذخیره کند
        if (m.Msg == WmEndSession && m.WParam == 0 && _flush is not null)
            StayOpen();
        base.WndProc(ref m);
    }

    private void DisposeWebView()
    {
        if (_web is null)
            return;
        Controls.Remove(_web);
        _web.Dispose();
        _web = null;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShutdownBlockReasonCreate(IntPtr window, string reason);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShutdownBlockReasonDestroy(IntPtr window);
}
