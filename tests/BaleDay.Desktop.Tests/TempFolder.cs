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

    public void Dispose()
    {
        GC.SuppressFinalize(this);
        Directory.Delete(Root, recursive: true);
    }
}
