using System.Globalization;

namespace BaleDay.Desktop.Storage;

/// <summary>
/// فایل خروجی را روی دسکتاپ می‌گذارد، جایی که بی‌جست‌وجو دیده می‌شود. هیچ فایلی رونویسی نمی‌شود (خروجی قبلی شاید هنوز به
/// سامانه نرفته باشد)، و اگر ویندوز دسکتاپ را ندهد («دسترسی کنترل‌شده به پوشه‌ها» برنامهٔ ناشناس را رد می‌کند) به Documents
/// و آخرش به پوشهٔ خود برنامه می‌رود؛ مسیر واقعی همیشه برگردانده می‌شود.
/// </summary>
internal sealed class ExportWriter(string tempFolder, IReadOnlyList<string?> targets, Action<string, Exception?> log)
{
    public const int MaxBytes = 50_000_000;
    private const int MaxNameLength = 120;

    /// <summary>فقط فایل داده؛ صفحه هیچ‌وقت نباید بتواند برنامه یا میان‌بُر روی دسکتاپ بگذارد.</summary>
    private static readonly HashSet<string> Extensions = new(StringComparer.OrdinalIgnoreCase) { ".xlsx", ".json", ".csv", ".txt", ".pdf", ".zip", ".jpg" };

    public string Write(string fileName, byte[] bytes)
    {
        if (bytes.Length == 0)
            throw new UserFacingException("فایل خروجی خالی بود و ساخته نشد.");
        if (bytes.Length > MaxBytes)
            throw new UserFacingException("فایل خروجی بیش از اندازه بزرگ است.");

        var (name, extension) = Sanitize(fileName);
        Directory.CreateDirectory(tempFolder);
        // اول جای دیگر کامل نوشته می‌شود تا فایل نصفه هیچ‌وقت روی دسکتاپ دیده نشود
        var temp = Path.Combine(tempFolder, Guid.NewGuid().ToString("N") + AtomicFile.TempSuffix);
        try
        {
            AtomicFile.WriteDurably(temp, bytes);
            foreach (var folder in targets.OfType<string>())
            {
                try
                {
                    Directory.CreateDirectory(folder);
                    return MoveInto(folder, name, extension, temp);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    log($"خروجی در {folder} ننشست", e);
                }
            }

            throw new UserFacingException("فایل خروجی در هیچ پوشه‌ای ذخیره نشد.");
        }
        finally
        {
            AtomicFile.TryDelete(temp);
        }
    }

    /// <summary>
    /// پوشه‌ای تازه از چند فایل (عکس‌ها) کنار خروجی اکسل. فایلی که <paramref name="read"/> برایش <c>null</c> بدهد شمرده
    /// می‌شود و بقیه می‌روند. اگر وسط کار نشد، پوشهٔ نیمه‌کارهٔ خودمان جمع می‌شود و جای بعدی امتحان می‌شود.
    /// </summary>
    public (string? Path, int Missing) WriteFolder(string name, IReadOnlyList<(string FileName, string Key)> files, Func<string, byte[]?> read)
    {
        var folderName = Sanitize(name + ".zip").Name;
        var present = files.Where(f => read(f.Key) is not null).ToList();
        if (present.Count == 0)
            return (null, files.Count);

        foreach (var parent in targets.OfType<string>())
        {
            string? made = null;
            try
            {
                Directory.CreateDirectory(parent);
                made = CreateFreeFolder(parent, folderName);
                foreach (var (fileName, key) in present)
                {
                    var (stem, extension) = Sanitize(fileName);
                    AtomicFile.WriteDurably(FreeFile(made, stem, extension), read(key) ?? throw new IOException("فایل وسط کار ناپدید شد"));
                }

                return (made, files.Count - present.Count);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or UserFacingException)
            {
                log($"پوشهٔ {folderName} در {parent} ننشست", e);
                TryDeleteFolder(made);
                if (e is UserFacingException)
                    throw;
            }
        }

        throw new UserFacingException("عکس‌ها در هیچ پوشه‌ای ذخیره نشد.");
    }

    private static string CreateFreeFolder(string parent, string name)
    {
        for (var copy = 1; copy < 1000; copy++)
        {
            var folder = Path.Combine(parent, copy == 1 ? name : $"{name} ({copy})");
            if (!Path.Exists(folder))
                return Directory.CreateDirectory(folder).FullName;
        }

        throw new IOException("نام آزاد پیدا نشد");
    }

    private static string FreeFile(string folder, string stem, string extension)
    {
        for (var copy = 1; ; copy++)
        {
            var file = Path.Combine(folder, copy == 1 ? stem + extension : $"{stem} ({copy}){extension}");
            if (!Path.Exists(file))
                return file;
        }
    }

    private static void TryDeleteFolder(string? folder)
    {
        try
        {
            if (folder is not null)
                Directory.Delete(folder, recursive: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // پوشهٔ نیمه‌کاره می‌ماند؛ خطای اصلی مهم‌تر است
        }
    }

    internal static (string Name, string Extension) Sanitize(string fileName)
    {
        var invalid = Path.GetInvalidFileNameChars();
        // نیم‌فاصله می‌ماند (فارسی لازمش دارد) ولی نویسه‌های جهت نه: «gpj.exe» را وارونه نشان می‌دهند
        var clean = new string([.. fileName.Select(c => invalid.Contains(c) ? '-' : c).Where(c => !IsDirectionMark(c))]).TrimEnd(' ', '.');
        var extension = Path.GetExtension(clean);
        if (!Extensions.Contains(extension))
            throw new UserFacingException("نوع فایل خروجی پذیرفته نیست.");

        var name = clean[..^extension.Length].Trim(' ', '.');
        if (name.Length > MaxNameLength)
            name = name[..MaxNameLength].TrimEnd(' ', '.');
        if (name.Length > 0 && char.IsHighSurrogate(name[^1]))
            name = name[..^1];
        if (name.Length == 0)
            name = "خروجی";
        // CON و همانندهایش در ویندوز نام دستگاه‌اند، حتی با پسوند
        var stem = name.Split('.')[0].TrimEnd().ToLower(CultureInfo.InvariantCulture);
        if (stem is "con" or "prn" or "aux" or "nul" || (stem.Length == 4 && (stem.StartsWith("com") || stem.StartsWith("lpt")) && char.IsDigit(stem[3])))
            name = "_" + name;
        return (name, extension);
    }

    private static bool IsDirectionMark(char c) => c is '\u200E' or '\u200F' or '\u061C' or (>= '\u202A' and <= '\u202E') or (>= '\u2066' and <= '\u2069');

    private static string MoveInto(string folder, string name, string extension, string temp)
    {
        for (var copy = 1; copy < 1000; copy++)
        {
            var target = Path.Combine(folder, copy == 1 ? name + extension : $"{name} ({copy}){extension}");
            if (AtomicFile.TryMoveNew(temp, target))
                return target;
        }

        throw new IOException("نام آزاد پیدا نشد");
    }
}
