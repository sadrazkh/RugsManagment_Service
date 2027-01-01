namespace BaleDay.Desktop.Tests;

/// <summary>پوشهٔ یک‌بارمصرف هر آزمون، با کمک‌های کوتاه برای ساختن دفتر.</summary>
public abstract class TempFolder : IDisposable
{
    protected string Root { get; } = Directory.CreateTempSubdirectory("baleday-test-").FullName;

    internal List<string> Logged { get; } = [];

    internal void Log(string message, Exception? error)
    {
        lock (Logged)
            Logged.Add(message);
    }

    protected string At(params string[] parts) => Path.Combine([Root, .. parts]);

    protected static string Doc(string id, string title = "") => $$$"""{"app":"rugs-baleday","schema":1,"doc":{"id":"{{{id}}}","title":"{{{title}}}"}}""";

    /// <summary>
    /// آزمون گاهی زودتر از کار پس‌زمینهٔ برنامه (آماده کردن پوشه، رونوشت عکس) تمام می‌شود و فایل هنوز باز است؛ روی ماشین
    /// دوهسته‌ای GitHub همین آزمون‌ها را گاهی می‌انداخت. فایلی که واقعاً بسته نشود بعد از این صبر باز هم خطاست.
    /// </summary>
    public void Dispose()
    {
        GC.SuppressFinalize(this);
        var deadline = Environment.TickCount64 + 5000;
        while (true)
        {
            try
            {
                Directory.Delete(Root, recursive: true);
                return;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException && Environment.TickCount64 < deadline)
            {
                Thread.Sleep(20);
            }
        }
    }
}
