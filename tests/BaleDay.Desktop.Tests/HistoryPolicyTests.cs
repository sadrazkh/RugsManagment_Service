using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Tests;

public sealed class HistoryPolicyTests
{
    private static readonly DateTime Start = new(2026, 12, 30, 6, 0, 0, DateTimeKind.Utc);

    /// <summary>مثل برنامهٔ واقعی: بعد از هر ذخیره هرس.</summary>
    private static List<HistoryEntry> Simulate(int count, TimeSpan every)
    {
        var kept = new List<HistoryEntry>();
        for (var i = 0; i < count; i++)
        {
            kept.Add(new HistoryEntry(i + 1, Start + every * i));
            var expired = HistoryPolicy.Expired(kept).ToHashSet();
            kept.RemoveAll(expired.Contains);
        }

        return kept;
    }

    [Fact]
    public void FewVersions_AreAllKept() => Assert.Equal(HistoryPolicy.KeepLatest, Simulate(HistoryPolicy.KeepLatest, TimeSpan.FromDays(100)).Count);

    [Fact]
    public void AWholeDay_KeepsRecentWorkDense_AndOldWorkSparse()
    {
        // ده ساعت، هر پنج ثانیه یک ذخیره
        var kept = Simulate(7200, TimeSpan.FromSeconds(5));
        var now = kept[^1].Utc;

        Assert.Equal(7200, kept[^1].Sequence);
        Assert.Equal(Enumerable.Range(7171, 30).Select(i => (long)i), kept.TakeLast(30).Select(e => e.Sequence));
        Assert.InRange(kept.Count, 100, HistoryPolicy.MaxEntries);
        var gaps = kept.Zip(kept.Skip(1), (a, b) => (Gap: b.Utc - a.Utc, Age: now - a.Utc)).ToList();
        Assert.All(gaps.Where(g => g.Age < TimeSpan.FromMinutes(58)), g => Assert.True(g.Gap <= TimeSpan.FromMinutes(2)));
        Assert.All(gaps, g => Assert.True(g.Gap <= TimeSpan.FromMinutes(20)));
    }

    [Fact]
    public void Years_StayBounded() => Assert.InRange(Simulate(3000, TimeSpan.FromHours(7)).Count, 30, HistoryPolicy.MaxEntries);
}
