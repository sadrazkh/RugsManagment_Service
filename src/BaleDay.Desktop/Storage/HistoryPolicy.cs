namespace BaleDay.Desktop.Storage;

/// <param name="Sequence">ترتیب واقعی ذخیره‌ها. از ساعت جداست چون ساعت دستگاه ممکن است وسط روز عقب برود.</param>
internal readonly record struct HistoryEntry(long Sequence, DateTime Utc);

/// <summary>
/// از نسخه‌های قبلی کدام بماند: ۳۰ تای آخر همه، بعد یکی در هر دقیقه تا یک ساعت، یکی در هر ده دقیقه تا یک روز، و یکی در هر
/// روز تا دو ماه. یعنی اشتباه همین الان دقیق برمی‌گردد و اشتباه دیروز هم هنوز چیزی برای برگشتن دارد، ولی پوشه بی‌انتها
/// بزرگ نمی‌شود.
/// </summary>
internal static class HistoryPolicy
{
    public const int KeepLatest = 30;

    /// <summary>سقف قطعی، حتی اگر ساعت دستگاه پرش کند و پله‌ها به‌هم بریزند.</summary>
    public const int MaxEntries = 300;

    public static IReadOnlyList<HistoryEntry> Expired(IEnumerable<HistoryEntry> entries)
    {
        var newestFirst = entries.OrderByDescending(e => e.Sequence).ToList();
        if (newestFirst.Count <= KeepLatest)
            return [];

        var now = newestFirst[0].Utc;
        var kept = KeepLatest;
        var buckets = new HashSet<(long Step, long Index)>();
        var expired = new List<HistoryEntry>();
        foreach (var entry in newestFirst.Skip(KeepLatest))
        {
            var step = StepFor(now - entry.Utc);
            if (kept < MaxEntries && step is { } s && buckets.Add((s.Ticks, entry.Utc.Ticks / s.Ticks)))
                kept++;
            else
                expired.Add(entry);
        }

        return expired;
    }

    private static TimeSpan? StepFor(TimeSpan age)
    {
        if (age <= TimeSpan.FromHours(1)) return TimeSpan.FromMinutes(1);
        if (age <= TimeSpan.FromDays(1)) return TimeSpan.FromMinutes(10);
        return age <= TimeSpan.FromDays(60) ? TimeSpan.FromDays(1) : null;
    }
}
