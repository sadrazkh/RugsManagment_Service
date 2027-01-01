using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace BaleDay.Desktop;

/// <summary>
/// فقط یک برنامه روی یک پوشهٔ داده. نگهبان، قفل یک فایل در همان پوشه است و نه Mutex نام‌دار: دو نویسنده روی همان فایل‌ها
/// ممنوع‌اند، حتی از دو نشست ویندوز؛ و اگر برنامه کشته شود ویندوز خودش قفل را برمی‌دارد.
/// </summary>
internal sealed class SingleInstance : IDisposable
{
    private readonly FileStream _lock;
    private readonly EventWaitHandle _activate;
    private RegisteredWaitHandle? _wait;

    private SingleInstance(FileStream file, EventWaitHandle activate) => (_lock, _activate) = (file, activate);

    /// <summary>
    /// <c>null</c> یعنی پنجرهٔ دیگری باز است و همان جلو آمد. اگر آن یکی در حال بسته شدن باشد (هنوز ذخیره می‌کند) کمی صبر
    /// می‌کند و جایش را می‌گیرد.
    /// </summary>
    public static SingleInstance? Acquire(string root, TimeSpan patience)
    {
        Directory.CreateDirectory(root);
        var eventName = @"Local\BaleDay-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(root).ToUpperInvariant())))[..24];
        var deadline = Environment.TickCount64 + (long)patience.TotalMilliseconds;
        while (true)
        {
            try
            {
                var file = new FileStream(Path.Combine(root, "app.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
                return new SingleInstance(file, new EventWaitHandle(false, EventResetMode.AutoReset, eventName));
            }
            catch (IOException e) when ((e.HResult & 0xFFFF) is 32 or 33)
            {
                if (EventWaitHandle.TryOpenExisting(eventName, out var other))
                {
                    using (other)
                    {
                        // ویندوز فقط به برنامه‌ای که کاربر همین حالا باز کرده اجازهٔ جلو آوردن پنجره می‌دهد؛ اجازه را به آن یکی می‌دهیم
                        AllowSetForegroundWindow(-1);
                        other.Set();
                    }

                    return null;
                }

                if (Environment.TickCount64 > deadline)
                    throw;
                Thread.Sleep(100);
            }
        }
    }

    public void OnActivated(Action action)
        => _wait = ThreadPool.RegisterWaitForSingleObject(_activate, (_, _) => action(), null, Timeout.Infinite, executeOnlyOnce: false);

    public void Dispose()
    {
        _wait?.Unregister(null);
        _activate.Dispose();
        _lock.Dispose();
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AllowSetForegroundWindow(int processId);
}
