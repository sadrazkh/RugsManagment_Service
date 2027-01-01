namespace BaleDay.Desktop.Storage;

/// <summary>
/// عکس‌های اختیاری، هر کدام یک فایل در <c>photos\{دفتر}\{عکس}.jpg</c> و کاملاً جدا از دفترها: قفل و صف خودش را دارد و
/// هیچ خطایش به ذخیرهٔ دفتر نمی‌رسد. عکس بعد از نشستن دیگر عوض نمی‌شود؛ پس رونوشت گرفتن یعنی «هر چه آنجا نیست ببر».
/// برداشتن عکس از دفتر فایل را پاک نمی‌کند، چون «برگردان» به آن نیاز دارد.
/// </summary>
internal sealed class PhotoStore(string root, BackupCopies? backups, Action<string, Exception?> log, Func<long>? freeBytes = null)
{
    public const int MaxBytes = 10_000_000;

    /// <summary>عکس هیچ‌وقت جای دفتر را روی دیسک نمی‌گیرد: زیر این مقدار، عکس تازه پذیرفته نمی‌شود.</summary>
    public const long ReservedBytes = 300_000_000;

    private readonly Lock _gate = new();
    private readonly string _folder = FolderIn(root);

    public static string FolderIn(string root) => Path.Combine(root, "photos");

    /// <summary>وقتی برمی‌گردد عکس روی خود دیسک نشسته است.</summary>
    public void Save(string docId, string photoId, byte[] jpeg)
    {
        var file = FileOf(docId, photoId);
        if (jpeg.Length > MaxBytes)
            throw new UserFacingException("این عکس خیلی سنگین است.");
        if (!IsJpeg(jpeg))
            throw new UserFacingException("عکس ناقص رسید؛ دوباره بگیرید.");
        if ((freeBytes ?? FreeBytes)() < ReservedBytes)
            throw new UserFacingException("جای خالی دیسک کم است؛ عکس ذخیره نشد تا جای دفتر بماند.");

        lock (_gate)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            AtomicFile.Write(file, jpeg);
        }

        backups?.PhotosChanged();
    }

    /// <summary><c>null</c> یعنی نیست. اگر اینجا نباشد یا خراب باشد رونوشت Documents و فلش هم دیده می‌شود (دستگاه تازه).</summary>
    public byte[]? Load(string docId, string photoId)
    {
        var file = FileOf(docId, photoId);
        lock (_gate)
        {
            if (AtomicFile.Read(file) is { } bytes && IsJpeg(bytes))
                return bytes;
            if (backups?.ReadPhoto(docId, photoId) is not { } copy || !IsJpeg(copy))
                return null;

            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file)!);
                AtomicFile.Write(file, copy);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                log($"عکس برگشته از رونوشت نوشته نشد: {photoId}", e);
            }

            return copy;
        }
    }

    /// <summary>عکس‌های دفتر حذف‌شده هم به پوشهٔ حذف‌شده‌ها می‌روند؛ رونوشت‌هایشان سر جایشان می‌مانند.</summary>
    public void Remove(string docId)
    {
        if (!DocumentStore.IsValidId(docId))
            return;
        lock (_gate)
        {
            var photos = Path.Combine(_folder, docId);
            if (!Directory.Exists(photos))
                return;
            var deleted = Directory.CreateDirectory(Path.Combine(root, "deleted")).FullName;
            AtomicFile.Retry(() => Directory.Move(photos, Path.Combine(deleted, $"{docId}-photos-{Guid.NewGuid().ToString("N")[..8]}")));
        }
    }

    private string FileOf(string docId, string photoId)
        => DocumentStore.IsValidId(docId) && DocumentStore.IsValidId(photoId)
            ? Path.Combine(_folder, docId, photoId + ".jpg")
            : throw new UserFacingException("شناسهٔ عکس درست نیست.");

    /// <summary>سر و ته JPEG؛ فایل صفرشده یا نصفه هیچ‌کدام را ندارد.</summary>
    private static bool IsJpeg(byte[] b) => b.Length > 4 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF && b[^2] == 0xFF && b[^1] == 0xD9;

    private long FreeBytes()
    {
        try
        {
            return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(root))!).AvailableFreeSpace;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException)
        {
            // ندانستن دلیل نپذیرفتن نیست؛ اگر واقعاً پر باشد خود نوشتن خطا می‌دهد
            return long.MaxValue;
        }
    }
}
