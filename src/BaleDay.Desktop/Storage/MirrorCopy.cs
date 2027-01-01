namespace BaleDay.Desktop.Storage;

/// <summary>
/// رونوشت پشتیبان در یک پوشه. آن پوشه ممکن است OneDrive، شبکه یا فلش باشد (کند، قفل، قطع)، پس با فاصلهٔ یک ثانیه و روی
/// صف خودش نوشته می‌شود و هیچ ذخیره‌ای منتظرش نمی‌ماند؛ نشد، کمی بعد با تازه‌ترین متن دوباره امتحان می‌کند.
/// </summary>
internal sealed class MirrorCopy : IDisposable
{
    private const string DeletedFolder = "حذف‌شده";
    private const string PreviousFolder = "قبلی";
    private const int MaxPrevious = 50;
    private const string PhotosFolder = "عکس‌ها";

    /// <summary>روی فلش کوچک هم جای خود دفتر بماند.</summary>
    private const long PhotoReserveBytes = 50_000_000;

    /// <summary>فایلی که OneDrive فقط روی ابر نگه داشته؛ خواندنش بی‌اینترنت برنامه را معطل می‌کند.</summary>
    private const FileAttributes CloudOnly = (FileAttributes)0x400000 | FileAttributes.Offline;

    private readonly string _folder;
    private readonly Action<string, Exception?> _log;
    private readonly TimeSpan _delay;
    private readonly TimeSpan _retryDelay;
    private readonly SerialQueue _queue = new();
    private readonly Lock _gate = new();
    private readonly Dictionary<string, byte[]?> _pending = new(StringComparer.Ordinal);
    /// <summary>دفترهایی که در این اجرا یک بار نوشته شده‌اند؛ فقط از نخ صف دست می‌خورد.</summary>
    private readonly HashSet<string> _written = new(StringComparer.Ordinal);
    private readonly System.Threading.Timer _timer;
    private bool _scheduled;

    /// <summary>عکس‌ها صف جدا دارند تا صد عکس عقب‌مانده، رونوشت آخرین ردیف دفتر را معطل نکند.</summary>
    private readonly SerialQueue _photos = new();
    private volatile bool _photosBehind = true;
    private long _photosRetryAt;

    public MirrorCopy(string folder, Action<string, Exception?> log, TimeSpan? delay = null, TimeSpan? retryDelay = null)
    {
        _folder = folder;
        _log = log;
        _delay = delay ?? TimeSpan.FromSeconds(1);
        _retryDelay = retryDelay ?? TimeSpan.FromSeconds(15);
        _timer = new System.Threading.Timer(_ => _ = _queue.Enqueue(Drain));
    }

    public void Save(string id, byte[] bytes) => Put(id, bytes);

    /// <summary>رونوشت دفتر حذف‌شده هم نابود نمی‌شود، به پوشهٔ «حذف‌شده» می‌رود.</summary>
    public void Remove(string id) => Put(id, null);

    /// <summary>همین حالا بنویس، ولی حداکثر تا <paramref name="limit"/> صبر کن (هنگام بستن برنامه).</summary>
    public async Task FlushAsync(TimeSpan limit)
    {
        var drained = _queue.Enqueue(Drain);
        await Task.WhenAny(drained, Task.Delay(limit)).ConfigureAwait(false);
    }

    /// <summary>رونوشت‌های در دسترس، برای وقتی که پوشهٔ اصلی از بین رفته است.</summary>
    public IEnumerable<(string Id, byte[] Bytes)> ReadAll()
    {
        if (!Directory.Exists(_folder))
            yield break;

        foreach (var file in Directory.EnumerateFiles(_folder, "*.json"))
        {
            byte[]? bytes = null;
            try
            {
                if ((File.GetAttributes(file) & CloudOnly) == 0)
                    bytes = AtomicFile.Read(file);
                else
                    _log($"رونوشت فقط روی ابر است: {Path.GetFileName(file)}", null);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                _log($"رونوشت خوانده نشد: {Path.GetFileName(file)}", e);
            }

            if (bytes is not null)
                yield return (Path.GetFileNameWithoutExtension(file), bytes);
        }
    }

    public void PhotosChanged() => _photosBehind = true;

    /// <summary>هر عکسی را که در رونوشت نیست می‌برد. مدام صدا زده می‌شود و اگر کاری نباشد هیچ کاری نمی‌کند.</summary>
    public void SyncPhotos(string source)
    {
        if (!_photosBehind || _photos.Pending > 0 || Environment.TickCount64 < Volatile.Read(ref _photosRetryAt))
            return;
        _ = _photos.Enqueue(() =>
        {
            _photosBehind = false;
            try
            {
                CopyMissingPhotos(source);
            }
            catch (Exception e)
            {
                _photosBehind = true;
                Volatile.Write(ref _photosRetryAt, Environment.TickCount64 + (long)_retryDelay.TotalMilliseconds);
                _log("رونوشت عکس‌ها نوشته نشد", e);
            }

            return true;
        });
    }

    public byte[]? ReadPhoto(string docId, string photoId)
    {
        var file = Path.Combine(_folder, PhotosFolder, docId, photoId + ".jpg");
        return File.Exists(file) && (File.GetAttributes(file) & CloudOnly) == 0 ? AtomicFile.Read(file) : null;
    }

    public void Dispose() => _timer.Dispose();

    private void CopyMissingPhotos(string source)
    {
        if (!Directory.Exists(source))
            return;
        if (!Directory.Exists(Path.GetDirectoryName(_folder)))
            throw new DirectoryNotFoundException(_folder);

        var drive = Path.GetPathRoot(Path.GetFullPath(_folder))!;
        foreach (var file in Directory.EnumerateFiles(source, "*.jpg", SearchOption.AllDirectories))
        {
            var target = Path.Combine(_folder, PhotosFolder, Path.GetRelativePath(source, file));
            if (File.Exists(target) || AtomicFile.Read(file) is not { } bytes)
                continue;
            // پوشهٔ شبکه‌ای DriveInfo ندارد
            if (!drive.StartsWith(@"\\", StringComparison.Ordinal) && new DriveInfo(drive).AvailableFreeSpace < PhotoReserveBytes + bytes.Length)
                throw new IOException("جای خالی برای عکس‌ها کم است");
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            AtomicFile.Write(target, bytes);
        }
    }

    private void Put(string id, byte[]? bytes)
    {
        lock (_gate)
        {
            _pending[id] = bytes;
            Schedule(_delay);
        }
    }

    private void Schedule(TimeSpan delay)
    {
        if (_scheduled)
            return;
        try
        {
            _scheduled = _timer.Change(delay, Timeout.InfiniteTimeSpan);
        }
        catch (ObjectDisposedException)
        {
            // برنامه در حال بسته شدن است
        }
    }

    private bool Drain()
    {
        KeyValuePair<string, byte[]?>[] batch;
        lock (_gate)
        {
            batch = [.. _pending];
            _pending.Clear();
            _scheduled = false;
        }

        foreach (var (id, bytes) in batch)
        {
            try
            {
                Apply(id, bytes);
            }
            catch (Exception e)
            {
                // هر خطایی، نه فقط خطای فایل: متن باید در صف بماند
                _log($"رونوشت پشتیبان نوشته نشد: {id}", e);
                lock (_gate)
                {
                    // اگر در این فاصله متن تازه‌تری رسیده همان می‌ماند
                    _pending.TryAdd(id, bytes);
                    Schedule(_retryDelay);
                }
            }
        }

        return true;
    }

    private void Apply(string id, byte[]? bytes)
    {
        var file = Path.Combine(_folder, id + ".json");
        if (bytes is not null)
        {
            // پوشهٔ بالایی باید از قبل باشد: اگر فلش دیگری با همان حرف درایو جا زده شده، روی آن چیزی ساخته نمی‌شود
            if (!Directory.Exists(Path.GetDirectoryName(_folder)))
                throw new DirectoryNotFoundException(_folder);
            Directory.CreateDirectory(_folder);
            if (!_written.Contains(id) && File.Exists(file) && (File.GetAttributes(file) & CloudOnly) == 0
                && AtomicFile.Read(file) is { } existing)
            {
                if (existing.AsSpan().SequenceEqual(bytes))
                {
                    _written.Add(id);
                    return;
                }

                KeepPrevious(id, existing);
            }

            AtomicFile.Write(file, bytes);
            _written.Add(id);
        }
        else if (File.Exists(file))
        {
            var deleted = Directory.CreateDirectory(Path.Combine(_folder, DeletedFolder)).FullName;
            File.Move(file, Path.Combine(deleted, id + ".json"), overwrite: true);
        }
    }

    /// <summary>
    /// رونوشتی که از اجرای قبل یا از دستگاه دیگری مانده و با متن ما فرق دارد، پیش از رونویسی کنار گذاشته می‌شود؛ شاید
    /// همان یکی تازه‌تر باشد (فلش میان دو دستگاه جابه‌جا شده).
    /// </summary>
    private void KeepPrevious(string id, byte[] existing)
    {
        var folder = Directory.CreateDirectory(Path.Combine(_folder, PreviousFolder)).FullName;
        AtomicFile.Write(Path.Combine(folder, $"{id}-{DateTime.UtcNow:yyyyMMdd'T'HHmmssfff}.json"), existing);
        foreach (var old in Directory.GetFiles(folder, id + "-*.json").OrderDescending(StringComparer.Ordinal).Skip(MaxPrevious))
            AtomicFile.TryDelete(old);
    }
}
