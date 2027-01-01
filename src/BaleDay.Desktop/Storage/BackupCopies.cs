namespace BaleDay.Desktop.Storage;

/// <summary>
/// رونوشت‌های دوم دفتر: پوشهٔ Documents و هر فلشی که پوشهٔ «دفتر عدل‌بندی» بالای آن باشد (یعنی همان فلشی که برنامه با آن
/// آمده). فلش برای روزی است که خود سرفیس بشکند یا گم شود: آخرین حالت دفتر بیرون از دستگاه هم هست.
///
/// فلش هر لحظه می‌تواند وصل یا بی‌خبر کشیده شود، پس هر چند ثانیه نگاه می‌کنیم. فلش تازه‌رسیده همهٔ دفترها را می‌گیرد، نه
/// فقط آن‌هایی که از این به بعد عوض شوند. روی فلشی که آن پوشه را ندارد هیچ چیزی ساخته نمی‌شود. هر جا صف خودش را دارد؛
/// کندی یا قطع هیچ‌کدام به ذخیرهٔ اصلی و به آن یکی نمی‌رسد.
/// </summary>
internal sealed class BackupCopies : IDisposable
{
    /// <summary>نام پوشهٔ بسته در scripts/build-baleday.ps1 هم همین است.</summary>
    public const string PackageFolder = "دفتر عدل‌بندی";
    public const string BackupFolder = "پشتیبان";

    private static readonly TimeSpan DriveRetry = TimeSpan.FromSeconds(4);

    private readonly MirrorCopy? _documents;
    private readonly Func<IEnumerable<string>> _removableDrives;
    private readonly Action<string, Exception?> _log;
    private readonly TimeSpan _pollEvery;
    private readonly TimeSpan? _delay;
    private readonly string? _photos;
    private readonly Lock _gate = new();
    private readonly Lock _scanGate = new();
    private readonly Dictionary<string, MirrorCopy> _drives = new(StringComparer.Ordinal);
    private System.Threading.Timer? _timer;
    private Action<MirrorCopy>? _copyAll;
    private bool _disposed;

    public BackupCopies(string? documentsFolder, Func<IEnumerable<string>> removableDrives, Action<string, Exception?> log,
        TimeSpan? pollEvery = null, TimeSpan? delay = null, TimeSpan? retryDelay = null, string? photos = null)
    {
        _documents = documentsFolder is null ? null : new MirrorCopy(documentsFolder, log, delay, retryDelay);
        _removableDrives = removableDrives;
        _log = log;
        _pollEvery = pollEvery ?? TimeSpan.FromSeconds(3);
        _delay = delay;
        _photos = photos;
    }

    /// <summary>
    /// از این به بعد فلش‌ها دیده می‌شوند. <paramref name="copyAll"/> حالت جاری همهٔ دفترها را به یک رونوشت می‌دهد؛ Documents هم
    /// یک بار می‌گیرد، چون اگر برنامه دفعهٔ قبل کشته شده باشد رونوشت آنجا یک ثانیه عقب مانده است.
    /// </summary>
    public void Start(Action<MirrorCopy> copyAll)
    {
        _copyAll = copyAll;
        if (_documents is not null)
            copyAll(_documents);
        lock (_gate)
        {
            if (!_disposed)
                _timer = new System.Threading.Timer(_ => Poll(), null, TimeSpan.Zero, Timeout.InfiniteTimeSpan);
        }
    }

    public void Save(string id, byte[] bytes)
    {
        foreach (var copy in Current())
            copy.Save(id, bytes);
    }

    public void Remove(string id)
    {
        foreach (var copy in Current())
            copy.Remove(id);
    }

    /// <summary>همهٔ رونوشت‌های در دسترس؛ یک دفتر ممکن است هم در Documents و هم روی فلش باشد.</summary>
    public IEnumerable<(string Id, byte[] Bytes)> ReadAll()
    {
        IEnumerable<(string, byte[])> all = _documents?.ReadAll() ?? [];
        foreach (var (_, folder) in FindDrives())
        {
            using var copy = new MirrorCopy(folder, _log);
            all = all.Concat([.. copy.ReadAll()]);
        }

        return all;
    }

    /// <summary>عکس تازه‌ای نشسته؛ در نگاه بعدی (چند ثانیه) به رونوشت‌ها می‌رود.</summary>
    public void PhotosChanged()
    {
        foreach (var copy in Current())
            copy.PhotosChanged();
    }

    public byte[]? ReadPhoto(string docId, string photoId)
    {
        foreach (var copy in Current())
        {
            try
            {
                if (copy.ReadPhoto(docId, photoId) is { } bytes)
                    return bytes;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                _log($"عکس {photoId} از رونوشت خوانده نشد", e);
            }
        }

        return null;
    }

    public Task FlushAsync(TimeSpan limit) => Task.WhenAll(Current().Select(c => c.FlushAsync(limit)));

    public void Dispose()
    {
        MirrorCopy[] copies;
        lock (_gate)
        {
            _disposed = true;
            _timer?.Dispose();
            copies = [.. _drives.Values];
            _drives.Clear();
        }

        foreach (var copy in copies)
            copy.Dispose();
        _documents?.Dispose();
    }

    /// <summary>فلش‌های تازه را اضافه و کشیده‌شده‌ها را کنار می‌گذارد.</summary>
    internal void Scan()
    {
        lock (_scanGate)
        {
            var present = FindDrives();
            var arrived = new List<MirrorCopy>();
            lock (_gate)
            {
                if (_disposed)
                    return;
                foreach (var gone in _drives.Keys.Except(present.Keys).ToList())
                {
                    // چیزی که نوشته نشده لازم نیست بماند: وقتی برگردد همهٔ دفترها را از نو می‌گیرد
                    _drives[gone].Dispose();
                    _drives.Remove(gone);
                    _log("فلش پشتیبان جدا شد", null);
                }

                foreach (var (key, folder) in present)
                {
                    if (_drives.ContainsKey(key))
                        continue;
                    var copy = new MirrorCopy(folder, _log, _delay, DriveRetry);
                    _drives.Add(key, copy);
                    arrived.Add(copy);
                    _log($"فلش پشتیبان وصل شد: {folder}", null);
                }
            }

            // بیرون از قفل: خواندن دفترها قفل خود انبار را می‌گیرد و ذخیره هم از آن طرف به همین قفل می‌رسد
            foreach (var copy in arrived)
                _copyAll?.Invoke(copy);
        }

        if (_photos is null)
            return;
        foreach (var copy in Current())
            copy.SyncPhotos(_photos);
    }

    private void Poll()
    {
        try
        {
            Scan();
        }
        catch (Exception e)
        {
            _log("جست‌وجوی فلش پشتیبان نشد", e);
        }

        lock (_gate)
        {
            if (!_disposed)
                _timer?.Change(_pollEvery, Timeout.InfiniteTimeSpan);
        }
    }

    private List<MirrorCopy> Current()
    {
        lock (_gate)
            return _documents is null ? [.. _drives.Values] : [_documents, .. _drives.Values];
    }

    /// <summary>
    /// کلید، زمان ساخت پوشه را هم دارد: اگر میان دو نگاه فلش دیگری با همان حرف درایو جا زده شود، فلش تازه حساب می‌شود.
    /// </summary>
    private Dictionary<string, string> FindDrives()
    {
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var root in _removableDrives())
        {
            var package = new DirectoryInfo(Path.Combine(root, PackageFolder));
            if (package.Exists)
                found[$"{package.FullName}|{package.CreationTimeUtc.Ticks}"] = Path.Combine(package.FullName, BackupFolder);
        }

        return found;
    }

    /// <summary>فلش‌ها و کارت‌های حافظهٔ آماده. هارد بیرونی را ویندوز «ثابت» می‌داند و اینجا نمی‌آید.</summary>
    public static IEnumerable<string> RemovableDrives()
    {
        foreach (var drive in DriveInfo.GetDrives())
        {
            if (drive.DriveType == DriveType.Removable && drive.IsReady)
                yield return drive.RootDirectory.FullName;
        }
    }
}
