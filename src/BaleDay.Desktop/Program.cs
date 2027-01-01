using BaleDay.Desktop.Bridge;
using BaleDay.Desktop.Storage;
using Microsoft.Web.WebView2.Core;

namespace BaleDay.Desktop;

internal static class Program
{
    private const string WebViewMissing =
        "برای باز شدن دفتر، بخش «WebView2» ویندوز لازم است و روی این دستگاه نیست.\n\n"
        + "۱) با یک دستگاهِ وصل به اینترنت این صفحه را باز کنید:\n"
        + "developer.microsoft.com/microsoft-edge/webview2\n"
        + "۲) از بخش Evergreen Standalone Installer فایل مناسب را بگیرید (برای بیشتر دستگاه‌ها x64).\n"
        + "۳) آن را روی همین دستگاه اجرا کنید و دوباره دفتر را باز کنید.\n\n"
        + "اطلاعات دفتر سر جایش است.";

    /// <summary>
    /// <c>--check</c>: اسکریپت ساخت بسته را بی باز کردن پنجره می‌سنجد (صفحه‌ها و DLL بومی WebView2 واقعاً داخل exe باشند)،
    /// چون بستهٔ ناقص بی‌خطا ساخته می‌شود و فقط روز عدل‌بندی معلوم می‌شد.
    /// </summary>
    [STAThread]
    private static int Main(string[] args)
    {
        if (args is ["--check"])
            return Check();

        ApplicationConfiguration.Initialize();
        var paths = AppPaths.Resolve();
        var log = new AppLog(paths.Logs);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Report(log, e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Report(log, e.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            log.Write("خطای کار پس‌زمینه", e.Exception);
            e.SetObserved();
        };

        try
        {
            using var instance = SingleInstance.Acquire(paths.Root, TimeSpan.FromSeconds(12));
            if (instance is null)
                return 0;

            log.Write($"شروع؛ نسخهٔ {Application.ProductVersion}");
            if (!HasWebView(log))
            {
                Dialogs.Error(WebViewMissing);
                return 2;
            }

            using var backups = new BackupCopies(paths.Mirror, paths.RemovableDrives, log.Write, photos: PhotoStore.FolderIn(paths.Root));
            var bridge = new BridgeDispatcher(
                new DocumentStore(paths.Root, backups, log.Write),
                new PhotoStore(paths.Root, backups, log.Write),
                new ExportWriter(paths.Temp, [paths.Desktop, paths.Documents, paths.Exports], log.Write),
                log.Write);
            // پیش از هر پیام صفحه در صف می‌نشیند، پس نخستین list بعد از آماده شدن پوشه‌هاست
            _ = Observe(bridge.Initialize(), log);

            using var form = new MainForm(paths, bridge, backups, new WebAssets(), log);
            instance.OnActivated(form.BringForward);
            Application.Run(form);
            log.Write("پایان");
            return 0;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            log.Write("پوشهٔ داده باز نشد", e);
            Dialogs.Error($"پوشهٔ اطلاعات دفتر باز نشد:\n{paths.Root}\n\nدستگاه را یک بار خاموش و روشن کنید و دوباره امتحان کنید.");
            return 1;
        }
    }

    private static int Check()
    {
        try
        {
            CoreWebView2Environment.GetAvailableBrowserVersionString();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            // خود WebView2 روی دستگاه سازنده نیست، ولی DLL پیدا شد و همین را می‌خواستیم
        }
        catch (Exception)
        {
            return 3;
        }

        return new WebAssets().HasStartPage ? 0 : 4;
    }

    private static bool HasWebView(AppLog log)
    {
        try
        {
            log.Write("WebView2 " + CoreWebView2Environment.GetAvailableBrowserVersionString());
            return true;
        }
        catch (WebView2RuntimeNotFoundException e)
        {
            log.Write("WebView2 نصب نیست", e);
            return false;
        }
    }

    private static async Task Observe(Task task, AppLog log)
    {
        try
        {
            await task.ConfigureAwait(false);
        }
        catch (Exception e)
        {
            log.Write("آماده کردن پوشه‌ها نشد", e);
        }
    }

    private static void Report(AppLog log, Exception? error)
    {
        log.Write("خطای پیش‌بینی‌نشده", error);
        Dialogs.Error($"یک خطای پیش‌بینی‌نشده پیش آمد. هر چه ثبت کرده‌اید روی دیسک است.\nاگر صفحه کار نمی‌کند برنامه را ببندید و دوباره باز کنید.\n\nفایل گزارش:\n{log.FilePath}");
    }
}
