using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace BaleDay.Desktop.Storage;

/// <param name="Unreadable">شناسهٔ دفترهایی که روی دیسک هستند ولی خوانده نشدند.</param>
internal sealed record DocumentList(IReadOnlyList<string> Texts, IReadOnlyList<string> Unreadable);

/// <summary>
/// دفترها روی دیسک، هر کدام یک فایل JSON.
///
/// <list type="bullet">
/// <item><c>docs\{id}.json</c> نسخهٔ جاری؛</item>
/// <item><c>history\{id}\</c> نسخه‌های قبلی، و خود نسخهٔ جاری هم آنجا هست؛ پس اگر فایل جاری خراب شود چیزی گم نمی‌شود؛</item>
/// <item><c>damaged\</c> فایل خرابی که جایش با نسخهٔ سالم پر شد (پاک نمی‌شود، شاید با دست چیزی از آن درآید)؛</item>
/// <item><c>deleted\</c> دفترهای حذف‌شده با همهٔ نسخه‌هایشان.</item>
/// </list>
///
/// متن سند اینجا معنا نمی‌شود؛ فقط سنجیده می‌شود که JSON کامل است و شناسهٔ خودش را دارد، تا متن نصفه یا دفتر دیگری
/// هیچ‌وقت جای فایل سالم ننشیند.
/// </summary>
internal sealed partial class DocumentStore
{
    public const int MaxTextLength = 20_000_000;

    private const string StampFormat = "yyyyMMdd'T'HHmmssfff";
    private static readonly UTF8Encoding Utf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private readonly Lock _gate = new();
    private readonly string _docs;
    private readonly string _history;
    private readonly string _damaged;
    private readonly string _deleted;
    private readonly BackupCopies? _backups;
    private readonly Action<string, Exception?> _log;
    private readonly TimeProvider _clock;
    private readonly Action<string, byte[]>? _writeTemp;

    /// <summary>با <c>\z</c> و نه <c>$</c>: دومی خط تازهٔ آخر را می‌پذیرد. حرف بزرگ نداریم چون ویندوز a و A را یک فایل می‌بیند.</summary>
    [GeneratedRegex(@"\A[a-z0-9][a-z0-9_-]{0,63}\z", RegexOptions.CultureInvariant)]
    private static partial Regex IdPattern();

    [GeneratedRegex(@"\A(con|prn|aux|nul|com[0-9]|lpt[0-9])\z", RegexOptions.CultureInvariant)]
    private static partial Regex ReservedName();

    public DocumentStore(string root, BackupCopies? backups, Action<string, Exception?> log, TimeProvider? clock = null, Action<string, byte[]>? writeTemp = null)
    {
        _docs = Path.Combine(root, "docs");
        _history = Path.Combine(root, "history");
        _damaged = Path.Combine(root, "damaged");
        _deleted = Path.Combine(root, "deleted");
        _backups = backups;
        _writeTemp = writeTemp;
        _log = log;
        _clock = clock ?? TimeProvider.System;
    }

    /// <summary>
    /// پوشه‌ها را می‌سازد و فایل موقتِ نیمه‌کارهٔ قطع قبلی را پاک می‌کند. اگر پوشهٔ اصلی اصلاً نبوده (ویندوز از نو نصب شده
    /// یا دستگاه تازه است) دفترها را از رونوشت Documents یا فلش برمی‌گرداند.
    /// </summary>
    public void Initialize()
    {
        lock (_gate)
        {
            var fresh = !Directory.Exists(_docs) && !Directory.Exists(_history);
            Directory.CreateDirectory(_docs);
            Directory.CreateDirectory(_history);
            foreach (var temp in Directory.EnumerateFiles(_docs, "*" + AtomicFile.TempSuffix)
                         .Concat(Directory.EnumerateFiles(_history, "*" + AtomicFile.TempSuffix, SearchOption.AllDirectories))
                         .ToList())
                AtomicFile.TryDelete(temp);

            if (fresh && _backups is not null)
                RestoreFromBackups(_backups);
        }

        _backups?.Start(CopyAllTo);
    }

    /// <summary>
    /// متن همهٔ دفترها، بی ترتیب. یک فایل خراب یا قفل‌شده بقیه را نمی‌اندازد ولی نامش گفته می‌شود: اگر بی‌صدا جا می‌ماند، صفحه
    /// دفتر خالی باز می‌کرد و کاربر گمان می‌کرد کار روزش پاک شده است.
    /// </summary>
    public DocumentList List()
    {
        lock (_gate)
        {
            var ids = Ids();
            var texts = new List<string>();
            var unreadable = new List<string>();
            // قفل ضدویروس یا پشتیبان‌گیر کوتاه است؛ روی هم دو ثانیه صبر، نه برای هر فایل
            var deadline = Environment.TickCount64 + 2000;
            foreach (var id in ids)
            {
                try
                {
                    if (ReadBest(id, TimeSpan.FromMilliseconds(Math.Max(0, deadline - Environment.TickCount64))) is { } bytes)
                        texts.Add(ToText(bytes));
                }
                catch (Exception e) when (e is UserFacingException or IOException or UnauthorizedAccessException)
                {
                    unreadable.Add(id);
                    _log($"دفتر {id} خوانده نشد", e);
                }
            }

            return new DocumentList(texts, unreadable);
        }
    }

    /// <summary>متن دفتر یا <c>null</c> اگر نباشد. فایل خراب با تازه‌ترین نسخهٔ سالم جایگزین می‌شود.</summary>
    public string? Load(string id)
    {
        RequireId(id);
        lock (_gate)
            return ReadBest(id) is { } bytes ? ToText(bytes) : null;
    }

    /// <summary>وقتی برمی‌گردد متن روی خود دیسک نشسته است.</summary>
    public void Save(string id, string text)
    {
        RequireId(id);
        if (text.Length > MaxTextLength)
            throw new UserFacingException("دفتر بیش از اندازه بزرگ است و ذخیره نشد.");

        byte[] bytes;
        try
        {
            bytes = Utf8.GetBytes(text);
        }
        catch (EncoderFallbackException e)
        {
            throw new UserFacingException("متن دفتر نویسهٔ خراب دارد و ذخیره نشد.", e);
        }

        if (!IsDocument(bytes, id))
            throw new UserFacingException("متن دفتر کامل نبود؛ فایل قبلی دست نخورد.");

        lock (_gate)
        {
            // پیش از نوشتن، نه پس از آن: اگر دیسک پر یا خراب باشد رونوشت‌ها تنها جایی‌اند که تازه‌ترین متن را می‌گیرند.
            // داخل همین قفل است تا ترتیبش با CopyAllTo به‌هم نخورد؛ خودش فقط در صف می‌گذارد.
            _backups?.Save(id, bytes);
            Directory.CreateDirectory(_docs);
            AtomicFile.Write(MainFile(id), bytes, _writeTemp);
            try
            {
                AddHistory(id, bytes);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // خود دفتر نشسته است؛ نبودن یک نسخهٔ قبلی دلیل نمی‌شود به کاربر بگوییم ذخیره نشد
                _log($"نسخهٔ قبلی {id} نوشته نشد", e);
            }
        }
    }

    /// <summary>دفتر و نسخه‌هایش را به پوشهٔ حذف‌شده‌ها می‌برد؛ نبودنش خطا نیست.</summary>
    public void Remove(string id)
    {
        RequireId(id);
        lock (_gate)
        {
            var main = MainFile(id);
            var history = Path.Combine(_history, id);
            if (!File.Exists(main) && !Directory.Exists(history))
                return;

            var target = Path.Combine(_deleted, $"{id}-{Stamp()}-{Guid.NewGuid().ToString("N")[..4]}");
            Directory.CreateDirectory(target);
            // اول نسخه‌ها: اگر وسط کار قطع شود دفتر هنوز کامل در فهرست است، نه اینکه از نسخه‌ها دوباره زنده شود
            if (Directory.Exists(history))
                AtomicFile.Retry(() => Directory.Move(history, Path.Combine(target, "history")));
            if (File.Exists(main))
                AtomicFile.Retry(() => File.Move(main, Path.Combine(target, id + ".json")));
            _backups?.Remove(id);
        }
    }

    public static bool IsValidId(string id) => IdPattern().IsMatch(id) && !ReservedName().IsMatch(id);

    private static void RequireId(string id)
    {
        if (!IsValidId(id))
            throw new UserFacingException("شناسهٔ دفتر درست نیست.");
    }

    private string MainFile(string id) => Path.Combine(_docs, id + ".json");

    private string Stamp() => _clock.GetUtcNow().UtcDateTime.ToString(StampFormat, CultureInfo.InvariantCulture);

    /// <summary>دفتری که فایل جاری‌اش گم شده ولی نسخه دارد هم هست؛ حذف عادی نسخه‌ها را هم می‌برد.</summary>
    private List<string> Ids()
        => [.. Directory.EnumerateFiles(_docs, "*.json").Select(f => Path.GetFileNameWithoutExtension(f)!)
            .Concat(Directory.EnumerateDirectories(_history).Select(d => Path.GetFileName(d)!))
            .Where(IsValidId)
            .Distinct(StringComparer.Ordinal)];

    /// <summary>حالت جاری همهٔ دفترها برای یک رونوشت تازه. قفل دفتربه‌دفتر است تا ذخیره پشت خواندن همه نماند.</summary>
    private void CopyAllTo(MirrorCopy copy)
    {
        List<string> ids;
        lock (_gate)
            ids = Ids();
        foreach (var id in ids)
        {
            try
            {
                lock (_gate)
                {
                    if (ReadBest(id) is { } bytes)
                        copy.Save(id, bytes);
                }
            }
            catch (Exception e) when (e is UserFacingException or IOException or UnauthorizedAccessException)
            {
                _log($"دفتر {id} به رونوشت نرفت", e);
            }
        }
    }

    private void RestoreFromBackups(BackupCopies backups)
    {
        try
        {
            // یک دفتر ممکن است در هر دو رونوشت باشد؛ آن که دیرتر عوض شده می‌ماند
            var newest = backups.ReadAll()
                .Where(b => IsValidId(b.Id) && IsDocument(b.Bytes, b.Id))
                .GroupBy(b => b.Id, StringComparer.Ordinal)
                .Select(g => g.MaxBy(b => UpdatedAt(b.Bytes), StringComparer.Ordinal));
            foreach (var (id, bytes) in newest)
            {
                AtomicFile.Write(MainFile(id), bytes);
                _log($"دفتر از رونوشت پشتیبان برگشت: {id}", null);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            _log("برگرداندن از رونوشت پشتیبان نشد", e);
        }
    }

    /// <summary>زمان ISO و همیشه UTC است، پس مقایسهٔ متنی کافی است.</summary>
    private static string UpdatedAt(byte[] bytes)
    {
        using var json = JsonDocument.Parse(WithoutBom(bytes));
        return json.RootElement.GetProperty("doc").TryGetProperty("updatedAt", out var at) && at.ValueKind == JsonValueKind.String ? at.GetString()! : "";
    }

    private byte[]? ReadBest(string id, TimeSpan? patience = null)
    {
        // خوانده نشدن (قفل) خطاست و به نسخهٔ قبلی نمی‌رویم: ذخیرهٔ بعدی روی فایل جاری سالم و تازه‌تر می‌نشست
        var main = AtomicFile.Read(MainFile(id), patience);
        if (main is not null && IsDocument(main, id))
            return main;

        var versions = History(id).OrderByDescending(h => h.Entry.Sequence).ToList();
        foreach (var (entry, file) in versions)
        {
            byte[]? backup;
            try
            {
                backup = AtomicFile.Read(file);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                _log($"نسخهٔ {entry.Sequence} از {id} خوانده نشد", e);
                continue;
            }

            if (backup is null || !IsDocument(backup, id))
                continue;
            Restore(id, main, backup, entry.Sequence);
            return backup;
        }

        // فایل جاری گم شده و هیچ نسخه‌ای هم سالم نیست: این «نبودن دفتر» نیست
        return main is null && versions.Count == 0
            ? null
            : throw new UserFacingException("فایل این دفتر خراب است و نسخهٔ سالمی از آن پیدا نشد. فایل سر جایش مانده است.");
    }

    private void Restore(string id, byte[]? damaged, byte[] backup, long sequence)
    {
        _log($"فایل {id} {(damaged is null ? "نبود" : "خراب بود")}؛ نسخهٔ {sequence} جایش نشست", null);
        try
        {
            if (damaged is not null)
            {
                Directory.CreateDirectory(_damaged);
                AtomicFile.WriteDurably(Path.Combine(_damaged, $"{id}-{Stamp()}-{Guid.NewGuid().ToString("N")[..4]}.json"), damaged);
            }

            AtomicFile.Write(MainFile(id), backup);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // متن سالم را داریم و به کاربر می‌رسد؛ ذخیرهٔ بعدی فایل را هم درست می‌کند
            _log($"جایگزینی فایل خراب {id} نشد", e);
        }
    }

    private void AddHistory(string id, byte[] bytes)
    {
        var folder = Path.Combine(_history, id);
        Directory.CreateDirectory(folder);
        var entries = History(id).ToDictionary(h => h.Entry, h => h.File);
        var added = new HistoryEntry(entries.Count == 0 ? 1 : entries.Keys.Max(e => e.Sequence) + 1, _clock.GetUtcNow().UtcDateTime);
        var file = Path.Combine(folder, $"{added.Sequence:D10}-{Stamp()}.json");
        AtomicFile.Write(file, bytes, _writeTemp);
        entries[added] = file;
        foreach (var expired in HistoryPolicy.Expired(entries.Keys))
            AtomicFile.TryDelete(entries[expired]);
    }

    private IEnumerable<(HistoryEntry Entry, string File)> History(string id)
    {
        var folder = Path.Combine(_history, id);
        if (!Directory.Exists(folder))
            yield break;

        foreach (var file in Directory.EnumerateFiles(folder, "*.json"))
        {
            var parts = Path.GetFileNameWithoutExtension(file).Split('-');
            if (parts.Length == 2
                && long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var sequence)
                && DateTime.TryParseExact(parts[1], StampFormat, CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var utc))
                yield return (new HistoryEntry(sequence, utc), file);
        }
    }

    private static bool IsDocument(byte[] bytes, string id)
    {
        try
        {
            using var json = JsonDocument.Parse(WithoutBom(bytes));
            return json.RootElement is { ValueKind: JsonValueKind.Object } root
                   && root.TryGetProperty("doc", out var doc) && doc.ValueKind == JsonValueKind.Object
                   && doc.TryGetProperty("id", out var own) && own.ValueKind == JsonValueKind.String
                   && own.ValueEquals(id);
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static ReadOnlyMemory<byte> WithoutBom(byte[] bytes)
        => bytes.AsSpan().StartsWith(Encoding.UTF8.Preamble) ? bytes.AsMemory(3) : bytes;

    private static string ToText(byte[] bytes) => Encoding.UTF8.GetString(WithoutBom(bytes).Span);
}
