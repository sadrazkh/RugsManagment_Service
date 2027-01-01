namespace BaleDay.Desktop;

/// <summary>
/// جای همه‌چیز روی دیسک.
///
/// نسخهٔ اصلی در <c>%LOCALAPPDATA%\BaleDay</c> است و نه در Documents: روی سرفیس Documents معمولاً به OneDrive وصل است و
/// OneDrive گاهی فایل را وسط نوشتن قفل می‌کند یا آن را «فقط روی ابر» می‌گذارد که بی‌اینترنت باز نمی‌شود. پس آنجا فقط یک
/// رونوشت پشتیبان می‌رود که جلوی چشم است و اگر دستگاه خراب شود در ابر هم مانده؛ نرسیدن آن هیچ ذخیره‌ای را عقب نمی‌اندازد.
/// رونوشت دیگر روی فلش برنامه است (<see cref="Storage.BackupCopies"/>).
/// </summary>
internal sealed record AppPaths(string Root, string? Mirror, string? Desktop, string? Documents)
{
    /// <summary>برای آزمون: همهٔ نوشتن‌ها (حتی «دسکتاپ» و «Documents») زیر همین پوشه می‌رود.</summary>
    public const string DataDirVariable = "BALEDAY_DATA_DIR";

    public string WebView => Path.Combine(Root, "webview");
    public string Logs => Path.Combine(Root, "logs");
    public string Temp => Path.Combine(Root, "tmp");
    public string Exports => Path.Combine(Root, "exports");

    /// <summary>در آزمون هر زیرپوشهٔ اینجا یک «فلش» است؛ فلش واقعی دستگاه دست نمی‌خورد.</summary>
    public string? TestDrives { get; private init; }

    public IEnumerable<string> RemovableDrives()
    {
        if (TestDrives is null)
            return Storage.BackupCopies.RemovableDrives();
        return Directory.Exists(TestDrives) ? Directory.GetDirectories(TestDrives) : [];
    }

    public static AppPaths Resolve() => Resolve(Environment.GetEnvironmentVariable(DataDirVariable));

    public static AppPaths Resolve(string? redirected)
    {
        if (!string.IsNullOrWhiteSpace(redirected))
        {
            var root = Path.GetFullPath(redirected);
            var documents = Path.Combine(root, "_documents");
            var desktop = Path.Combine(root, "_desktop");
            Directory.CreateDirectory(documents);
            Directory.CreateDirectory(desktop);
            return new AppPaths(root, Path.Combine(documents, Storage.BackupCopies.PackageFolder), desktop, documents) { TestDrives = Path.Combine(root, "_drives") };
        }

        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify);
        var realDocuments = Folder(Environment.SpecialFolder.MyDocuments);
        return new AppPaths(
            Path.Combine(local, "BaleDay"),
            realDocuments is null ? null : Path.Combine(realDocuments, Storage.BackupCopies.PackageFolder),
            Folder(Environment.SpecialFolder.DesktopDirectory),
            realDocuments);
    }

    private static string? Folder(Environment.SpecialFolder folder)
        => Environment.GetFolderPath(folder) is { Length: > 0 } path ? path : null;
}
