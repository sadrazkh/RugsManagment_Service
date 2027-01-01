namespace BaleDay.Desktop;

/// <summary>
/// گزارش خطا در یک فایل متنی ساده. خودش هیچ‌وقت خطا نمی‌دهد: گزارش ننوشتن نباید جلوی ذخیرهٔ دفتر را بگیرد.
/// متن دفتر در آن نوشته نمی‌شود، فقط شناسه و خطا.
/// </summary>
internal sealed class AppLog(string folder)
{
    private const long MaxBytes = 1_000_000;
    private readonly Lock _gate = new();

    public string FilePath { get; } = Path.Combine(folder, "app.log");

    public void Write(string message, Exception? error = null)
    {
        lock (_gate)
        {
            try
            {
                Directory.CreateDirectory(folder);
                if (new FileInfo(FilePath) is { Exists: true, Length: > MaxBytes })
                    File.Move(FilePath, Path.ChangeExtension(FilePath, ".old.log"), overwrite: true);
                File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}{(error is null ? "" : Environment.NewLine + error)}{Environment.NewLine}");
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // جایی برای گفتنش نیست
            }
        }
    }
}
