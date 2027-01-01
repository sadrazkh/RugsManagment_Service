using System.Text;
using System.Text.Json;
using BaleDay.Desktop.Bridge;
using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Tests;

public sealed class DocumentStoreTests : TempFolder
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 30, 8, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private readonly Clock _clock = new();

    private DocumentStore Open(BackupCopies? backups = null)
    {
        var store = new DocumentStore(Root, backups, Log, _clock);
        store.Initialize();
        return store;
    }

    private string[] History(string id) => Directory.Exists(At("history", id)) ? Directory.GetFiles(At("history", id)) : [];

    [Fact]
    public void SaveThenLoad_ReturnsTheSameText()
    {
        var store = Open();
        store.Save("d1", Doc("d1", "عدل‌بندی ۱۴۰۵"));
        store.Save("d1", Doc("d1", "دوم"));

        Assert.Equal(Doc("d1", "دوم"), Open().Load("d1"));
        Assert.Null(store.Load("nothing"));
        Assert.Empty(Directory.GetFiles(Root, "*.tmp", SearchOption.AllDirectories));
    }

    [Theory]
    [InlineData("")]
    [InlineData("""{"app":"rugs-baleday","schema":1,"doc":{"id":"d1","tit""")]
    [InlineData("""{"doc":{"id":"d1"}} x""")]
    [InlineData("""{"doc":{"id":"other"}}""")]
    [InlineData("""{"doc":{"id":5}}""")]
    [InlineData("[]")]
    [InlineData("null")]
    public void IncompleteText_NeverReplacesAGoodFile(string bad)
    {
        var store = Open();
        store.Save("d1", Doc("d1", "سالم"));

        Assert.Throws<UserFacingException>(() => store.Save("d1", bad));
        Assert.Equal(Doc("d1", "سالم"), store.Load("d1"));
    }

    [Theory]
    [InlineData("../x")]
    [InlineData("..\\x")]
    [InlineData("a/b")]
    [InlineData("C:\\x")]
    [InlineData("a:b")]
    [InlineData("..")]
    [InlineData("")]
    [InlineData("con")]
    [InlineData("com1")]
    [InlineData("A")]
    [InlineData("a\n")]
    [InlineData("a.json")]
    [InlineData("فرش")]
    public void UnsafeIds_AreRejectedByEveryOperation(string id)
    {
        var store = Open();
        var before = Directory.GetFileSystemEntries(Root, "*", SearchOption.AllDirectories);

        Assert.Throws<UserFacingException>(() => store.Save(id, """{"doc":{}}"""));
        Assert.Throws<UserFacingException>(() => store.Load(id));
        Assert.Throws<UserFacingException>(() => store.Remove(id));
        Assert.Equal(before, Directory.GetFileSystemEntries(Root, "*", SearchOption.AllDirectories));
    }

    [Theory]
    [InlineData("truncated")]
    [InlineData("zeros")]
    [InlineData("empty")]
    public void DamagedFile_FallsBackToTheNewestValidVersion_AndIsKept(string kind)
    {
        var store = Open();
        store.Save("d1", Doc("d1", "یک"));
        store.Save("d1", Doc("d1", "دو"));
        store.Save("d1", Doc("d1", "سه"));
        var damaged = kind switch
        {
            "truncated" => Encoding.UTF8.GetBytes(Doc("d1", "سه")[..30]),
            "zeros" => new byte[200], // همان چیزی که قطع برق گاهی جا می‌گذارد
            _ => [],
        };
        File.WriteAllBytes(At("docs", "d1.json"), damaged);

        Assert.Equal(Doc("d1", "سه"), store.Load("d1"));
        Assert.Equal(damaged, File.ReadAllBytes(Assert.Single(Directory.GetFiles(At("damaged")))));
        Assert.Equal(Doc("d1", "سه"), File.ReadAllText(At("docs", "d1.json")));
    }

    [Fact]
    public void DamagedNewestVersion_IsSkippedToo()
    {
        var store = Open();
        store.Save("d1", Doc("d1", "یک"));
        store.Save("d1", Doc("d1", "دو"));
        File.WriteAllText(At("docs", "d1.json"), "{");
        File.WriteAllText(History("d1").Order(StringComparer.Ordinal).Last(), "{");

        Assert.Equal(Doc("d1", "یک"), store.Load("d1"));
    }

    [Fact]
    public void List_SurvivesBadLockedAndMissingFiles()
    {
        var store = Open();
        store.Save("good", Doc("good"));
        store.Save("lost", Doc("lost"));
        store.Save("locked", Doc("locked"));
        File.Delete(At("docs", "lost.json"));
        store.Save("gone", Doc("gone")); // نه فایل جاری، نه نسخهٔ سالم
        File.Delete(At("docs", "gone.json"));
        File.WriteAllText(Assert.Single(History("gone")), "{");
        File.WriteAllText(At("docs", "hopeless.json"), "not json");
        File.WriteAllText(At("docs", "نام بد.json"), "x");
        using var hold = new FileStream(At("docs", "locked.json"), FileMode.Open, FileAccess.Read, FileShare.None);

        var list = store.List();
        Assert.Equal([Doc("good"), Doc("lost")], list.Texts.Order(StringComparer.Ordinal));
        Assert.Equal(["gone", "hopeless", "locked"], list.Unreadable.Order(StringComparer.Ordinal));
        Assert.Throws<UserFacingException>(() => store.Load("hopeless"));
        Assert.Equal("not json", File.ReadAllText(At("docs", "hopeless.json")));
    }

    /// <summary>قفل بودن «خراب» نیست: اگر نسخهٔ قدیمی را می‌دادیم ذخیرهٔ بعدی روی فایل تازه‌تر می‌نشست.</summary>
    [Fact]
    public void LockedFile_IsAnError_NotAnOlderVersion()
    {
        var store = Open();
        store.Save("d1", Doc("d1"));
        using (new FileStream(At("docs", "d1.json"), FileMode.Open, FileAccess.Read, FileShare.None))
            Assert.ThrowsAny<IOException>(() => store.Load("d1"));
        Assert.Equal(Doc("d1"), store.Load("d1"));
    }

    /// <summary>نخ مستقل، نه Timer: روی ماشین دوهسته‌ای نخ‌های مشترک پرند و قفل دیرتر از صبر برنامه آزاد می‌شد.</summary>
    private static void ReleaseAfter(FileStream hold, int milliseconds) => new Thread(() =>
    {
        Thread.Sleep(milliseconds);
        hold.Dispose();
    }) { IsBackground = true, Priority = ThreadPriority.AboveNormal }.Start();

    [Fact]
    public void BriefLock_IsWaitedOut()
    {
        var store = Open();
        store.Save("d1", Doc("d1", "یک"));
        var hold = new FileStream(At("docs", "d1.json"), FileMode.Open, FileAccess.Read, FileShare.Read);
        ReleaseAfter(hold, 120);

        store.Save("d1", Doc("d1", "دو"));
        Assert.Equal(Doc("d1", "دو"), store.Load("d1"));
    }

    /// <summary>مسیر بلندتر از ۲۶۰ نویسه، مثل Documents در یک OneDrive سازمانی.</summary>
    [Fact]
    public void VeryLongPaths_Work()
    {
        var deep = At(new string('a', 120), new string('b', 120));
        var store = new DocumentStore(deep, null, Log, _clock);
        store.Initialize();
        store.Save("d1", Doc("d1", "یک"));
        store.Save("d1", Doc("d1", "دو"));
        Assert.Equal(Doc("d1", "دو"), store.Load("d1"));
        Assert.Equal(2, Directory.GetFiles(Path.Combine(deep, "history", "d1"), "*.json").Length);
        Assert.Equal(Path.Combine(deep, "خروجی.xlsx"), new ExportWriter(At("tmp"), [deep], Log).Write("خروجی.xlsx", [1]));
        store.Remove("d1");
        Assert.Empty(store.List().Texts);
        Assert.Empty(Logged);
    }

    [Fact]
    public void List_WaitsOutALongerLock()
    {
        var store = Open();
        store.Save("d1", Doc("d1"));
        var hold = new FileStream(At("docs", "d1.json"), FileMode.Open, FileAccess.Read, FileShare.None);
        ReleaseAfter(hold, 900);
        Assert.Equal([Doc("d1")], store.List().Texts);
    }

    [Fact]
    public void Remove_MovesTheDocumentAndItsHistory_AndItStaysGone()
    {
        var store = Open();
        store.Save("d1", Doc("d1", "یک"));
        store.Save("d1", Doc("d1", "دو"));
        store.Remove("d1");
        store.Remove("d1");

        Assert.Null(store.Load("d1"));
        Assert.Empty(store.List().Texts);
        Assert.Empty(store.List().Unreadable);
        var folder = Assert.Single(Directory.GetDirectories(At("deleted")));
        Assert.Equal(Doc("d1", "دو"), File.ReadAllText(Path.Combine(folder, "d1.json")));
        Assert.Equal(2, Directory.GetFiles(Path.Combine(folder, "history")).Length);
    }

    [Fact]
    public void StaleTempFiles_AreCleanedOnStart()
    {
        Open().Save("d1", Doc("d1"));
        File.WriteAllText(At("docs", "d1.json.abc.tmp"), "{\"half");
        var store = Open();

        Assert.Equal([Doc("d1")], store.List().Texts);
        Assert.Empty(Directory.GetFiles(At("docs"), "*.tmp"));
    }

    [Fact]
    public void History_StaysBounded_AndNewestSurvivesAClockJumpBack()
    {
        var store = Open();
        for (var i = 0; i < 400; i++)
        {
            if (i == 350)
                _clock.Now -= TimeSpan.FromDays(400);
            _clock.Now += TimeSpan.FromMinutes(3);
            store.Save("d1", Doc("d1", i.ToString()));
        }

        Assert.InRange(History("d1").Length, HistoryPolicy.KeepLatest, HistoryPolicy.MaxEntries);
        File.Delete(At("docs", "d1.json"));
        Assert.Equal(Doc("d1", "399"), store.Load("d1"));
    }

    /// <summary>دیسک وسط نوشتن پر می‌شود: فایل موقت نصفه می‌ماند و فایل اصلی دست نخورده.</summary>
    [Fact]
    public async Task DiskFull_LeavesThePreviousFileWhole_TellsThePage_AndStillReachesTheBackups()
    {
        var full = false;
        void WriteTemp(string path, byte[] bytes)
        {
            if (!full)
            {
                AtomicFile.WriteDurably(path, bytes);
                return;
            }

            File.WriteAllBytes(path, bytes[..(bytes.Length / 2)]);
            throw new IOException("There is not enough space on the disk.", unchecked((int)0x80070070));
        }

        Directory.CreateDirectory(At("documents"));
        using var backups = new BackupCopies(At("documents", "copy"), () => [], Log, delay: TimeSpan.FromHours(1));
        var bridge = new BridgeDispatcher(new DocumentStore(Root, backups, Log, _clock, WriteTemp), new PhotoStore(Root, null, Log), new ExportWriter(At("tmp"), [], Log), Log);
        await bridge.Initialize();
        string Message(string title) => JsonSerializer.Serialize(new { id = "r", op = "save", args = new { docId = "d1", text = Doc("d1", title) } });
        Assert.Contains("\"ok\":true", await bridge.HandleAsync(Message("یک")));

        full = true;
        var reply = await bridge.HandleAsync(Message("دو"));
        Assert.Contains("\"ok\":false", reply);
        Assert.Contains("جای خالی دیسک تمام شده است", reply);
        Assert.True(bridge.LastSaveFailed);
        Assert.Equal(Doc("d1", "یک"), File.ReadAllText(At("docs", "d1.json")));
        Assert.Empty(Directory.GetFiles(At("docs"), "*.tmp"));
        await backups.FlushAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(Doc("d1", "دو"), File.ReadAllText(At("documents", "copy", "d1.json")));

        full = false;
        Assert.Contains("\"ok\":true", await bridge.HandleAsync(Message("دو")));
        Assert.Equal(Doc("d1", "دو"), Open().Load("d1"));
    }
}
