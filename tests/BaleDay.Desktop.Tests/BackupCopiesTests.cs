using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Tests;

/// <summary>رونوشت Documents و فلش. «فلش» اینجا یک پوشه است که وصل و جدا شدنش با ساختن و جابه‌جا کردن آن است.</summary>
public sealed class BackupCopiesTests : TempFolder
{
    private static readonly TimeSpan Never = TimeSpan.FromHours(1);
    private static readonly TimeSpan Soon = TimeSpan.FromMilliseconds(20);

    public BackupCopiesTests()
    {
        Directory.CreateDirectory(At("documents"));
        Directory.CreateDirectory(At("drives"));
    }

    private BackupCopies Backups(bool documents = true, bool live = false)
        => new(documents ? At("documents", "copy") : null, () => Directory.GetDirectories(At("drives")), Log, live ? Soon : Never, live ? Soon : Never, Soon, PhotoStore.FolderIn(At("data")));

    private DocumentStore Open(BackupCopies backups)
    {
        var store = new DocumentStore(At("data"), backups, Log);
        store.Initialize();
        return store;
    }

    private string PlugIn(string drive, bool withPackage = true)
    {
        Directory.CreateDirectory(withPackage ? At("drives", drive, BackupCopies.PackageFolder) : At("drives", drive));
        return Path.Combine(At("drives", drive), BackupCopies.PackageFolder, BackupCopies.BackupFolder);
    }

    private static Task Flush(BackupCopies backups) => backups.FlushAsync(TimeSpan.FromSeconds(10));

    private static async Task Until(Func<bool> condition)
    {
        for (var i = 0; i < 400 && !condition(); i++)
            await Task.Delay(20);
        Assert.True(condition());
    }

    private static bool Holds(string file, string text)
    {
        try
        {
            return File.ReadAllText(file) == text;
        }
        catch (IOException)
        {
            return false;
        }
    }

    private static string Dated(string id, string title, string updatedAt) => $$$"""{"doc":{"id":"{{{id}}}","title":"{{{title}}}","updatedAt":"{{{updatedAt}}}"}}""";

    [Fact]
    public async Task DrivePluggedInLater_GetsEveryNotebook_ThenEverySave_WithoutAnyCall()
    {
        using var backups = Backups(live: true);
        var store = Open(backups);
        store.Save("old", Doc("old"));
        store.Save("d1", Doc("d1", "یک"));

        var copy = PlugIn("E");
        await Until(() => Holds(Path.Combine(copy, "old.json"), Doc("old")) && Holds(Path.Combine(copy, "d1.json"), Doc("d1", "یک")));
        store.Save("d1", Doc("d1", "دو"));
        await Until(() => Holds(Path.Combine(copy, "d1.json"), Doc("d1", "دو")) && Holds(At("documents", "copy", "d1.json"), Doc("d1", "دو")));
    }

    [Fact]
    public async Task DriveWithoutThePackageFolder_IsNeverTouched()
    {
        PlugIn("F", withPackage: false);
        using var backups = Backups();
        var store = Open(backups);
        backups.Scan();
        store.Save("d1", Doc("d1"));
        await Flush(backups);
        Assert.Empty(Directory.GetFileSystemEntries(At("drives", "F")));
    }

    [Fact]
    public async Task SuddenRemoval_DoesNotDisturbSaves_AndTheDriveCatchesUpWhenItReturns()
    {
        var copy = PlugIn("E");
        using var backups = Backups();
        var store = Open(backups);
        backups.Scan();
        store.Save("d1", Doc("d1", "یک"));
        await Flush(backups);

        // کشیده شد و ما هنوز نفهمیده‌ایم؛ فلش دیگری با همان حرف درایو هم جایش آمده
        Directory.Move(At("drives", "E"), At("pulled"));
        PlugIn("E", withPackage: false);
        store.Save("d1", Doc("d1", "دو"));
        await Flush(backups);
        Assert.Empty(Directory.GetFileSystemEntries(At("drives", "E")));
        Assert.Equal(Doc("d1", "دو"), store.Load("d1"));
        Assert.Equal(Doc("d1", "دو"), File.ReadAllText(At("documents", "copy", "d1.json")));

        backups.Scan();
        store.Save("d2", Doc("d2"));
        Directory.Delete(At("drives", "E"));
        Directory.Move(At("pulled"), At("drives", "E"));
        backups.Scan();
        await Flush(backups);
        Assert.Equal(Doc("d1", "دو"), File.ReadAllText(Path.Combine(copy, "d1.json")));
        Assert.Equal(Doc("d2"), File.ReadAllText(Path.Combine(copy, "d2.json")));
    }

    [Fact]
    public async Task ADifferentCopyAlreadyOnTheDrive_IsKeptAside()
    {
        var copy = PlugIn("E");
        Directory.CreateDirectory(copy);
        File.WriteAllText(Path.Combine(copy, "d1.json"), Doc("d1", "از دستگاه دیگر"));
        using var backups = Backups();
        var store = Open(backups); // پوشهٔ داده نبود، پس همین متن برمی‌گردد
        Assert.Equal(Doc("d1", "از دستگاه دیگر"), store.Load("d1"));
        File.WriteAllText(Path.Combine(copy, "d1.json"), Doc("d1", "تازه‌تر از دستگاه دیگر"));

        store.Save("d1", Doc("d1", "ما"));
        backups.Scan();
        store.Save("d1", Doc("d1", "ما ۲"));
        await Flush(backups);
        Assert.Equal(Doc("d1", "ما ۲"), File.ReadAllText(Path.Combine(copy, "d1.json")));
        Assert.Equal(Doc("d1", "تازه‌تر از دستگاه دیگر"), File.ReadAllText(Assert.Single(Directory.GetFiles(Path.Combine(copy, "قبلی")))));
    }

    [Fact]
    public async Task ANewMachine_TakesTheNewestOfAllCopies_AndRemovedNotebooksStayOut()
    {
        using (var backups = Backups())
        {
            var store = Open(backups);
            store.Save("d1", Dated("d1", "کهنه", "2026-12-30T10:00:00.000Z"));
            store.Save("gone", Doc("gone"));
            store.Remove("gone");
            await Flush(backups);
        }

        var copy = PlugIn("E");
        Directory.CreateDirectory(copy);
        File.WriteAllText(Path.Combine(copy, "d1.json"), Dated("d1", "تازه", "2026-12-30T10:00:01.000Z"));
        File.WriteAllText(Path.Combine(copy, "broken.json"), "{");
        Directory.Delete(At("data"), recursive: true);

        using var again = Backups();
        Assert.Equal([Dated("d1", "تازه", "2026-12-30T10:00:01.000Z")], Open(again).List().Texts);
    }

    [Fact]
    public async Task Photos_ReachTheDriveAndDocuments_AndComeBackFromTheDriveOnANewMachine()
    {
        byte[] jpeg = [0xFF, 0xD8, 0xFF, 7, 0xFF, 0xD9];
        var copy = PlugIn("E");
        using (var backups = Backups(live: true))
        {
            Open(backups).Save("d1", Doc("d1"));
            new PhotoStore(At("data"), backups, Log).Save("d1", "p1", jpeg);
            await Until(() => File.Exists(Path.Combine(copy, "عکس‌ها", "d1", "p1.jpg")) && File.Exists(At("documents", "copy", "عکس‌ها", "d1", "p1.jpg")));
        }

        await Task.Delay(100);
        Directory.Delete(At("data"), recursive: true);
        Directory.Delete(At("documents", "copy"), recursive: true);
        using var again = Backups();
        Open(again);
        again.Scan();
        var photos = new PhotoStore(At("data"), again, Log);
        Assert.Equal(jpeg, photos.Load("d1", "p1"));
        Assert.True(File.Exists(At("data", "photos", "d1", "p1.jpg")));
        Assert.Null(photos.Load("d1", "p2"));
    }

    [Fact]
    public void LowDisk_RefusesThePhoto_ToKeepRoomForTheNotebook()
    {
        var photos = new PhotoStore(At("data"), null, Log, () => PhotoStore.ReservedBytes - 1);
        Assert.Throws<UserFacingException>(() => photos.Save("d1", "p1", [0xFF, 0xD8, 0xFF, 7, 0xFF, 0xD9]));
        Assert.False(Directory.Exists(At("data")));
    }

    /// <summary>کشته شدن برنامه پیش از رسیدن نوبت رونوشت؛ اجرای بعدی جبرانش می‌کند.</summary>
    [Fact]
    public async Task ACopyLeftBehindByAKill_IsBroughtUpToDateOnTheNextStart()
    {
        using (var killed = Backups())
            Open(killed).Save("d1", Doc("d1"));
        Assert.False(File.Exists(At("documents", "copy", "d1.json")));

        using var backups = Backups();
        Open(backups);
        await Flush(backups);
        Assert.Equal(Doc("d1"), File.ReadAllText(At("documents", "copy", "d1.json")));
    }

    [Fact]
    public async Task UnreachableDocuments_NeverFailsASave_AndRecovers()
    {
        File.WriteAllText(At("documents", "copy"), "یک فایل، جایی که باید پوشه باشد");
        using var backups = Backups();
        var store = Open(backups);
        store.Save("d1", Doc("d1"));
        await Flush(backups);
        Assert.Equal(Doc("d1"), store.Load("d1"));
        Assert.Contains(Logged.ToArray(), m => m.StartsWith("رونوشت پشتیبان نوشته نشد"));

        File.Delete(At("documents", "copy"));
        await Until(() => Holds(At("documents", "copy", "d1.json"), Doc("d1")));
    }
}
