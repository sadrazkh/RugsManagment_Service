using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Tests;

public sealed class ExportWriterTests : TempFolder
{
    private ExportWriter Writer(params string?[] targets) => new(At("tmp"), targets, Log);

    [Fact]
    public void Collisions_GetANumber_AndNothingIsOverwritten()
    {
        var writer = Writer(At("desktop"));
        var paths = Enumerable.Range(1, 3).Select(i => writer.Write("عدل‌بندی.xlsx", [(byte)i])).ToList();

        Assert.Equal([At("desktop", "عدل‌بندی.xlsx"), At("desktop", "عدل‌بندی (2).xlsx"), At("desktop", "عدل‌بندی (3).xlsx")], paths);
        Assert.Equal([1, 2, 3], paths.Select(p => (int)File.ReadAllBytes(p).Single()));
        Assert.Empty(Directory.GetFiles(At("tmp")));
    }

    [Theory]
    [InlineData(@"..\..\evil.xlsx", "-..-evil")]
    [InlineData(@"C:\x\y.xlsx", "C--x-y")]
    [InlineData("a/b:c*?.xlsx", "a-b-c--")]
    [InlineData("  نام . .xlsx", "نام")]
    [InlineData(".xlsx", "خروجی")]
    [InlineData("con.xlsx", "_con")]
    [InlineData("NUL.tar.xlsx", "_NUL.tar")]
    [InlineData("a\u202Eb\u200Cc.xlsx", "ab\u200Cc")]
    public void Names_AreMadeSafe_AndStayInsideTheFolder(string name, string expected)
    {
        Assert.Equal(expected, ExportWriter.Sanitize(name).Name);
        var path = Writer(At("desktop")).Write(name, [1]);
        Assert.Equal(At("desktop"), Path.GetDirectoryName(path));
        Assert.True(File.Exists(path));
    }

    [Theory]
    [InlineData("x.exe")]
    [InlineData("x.xlsx.lnk")]
    [InlineData("x.xlsx:evil.bat")]
    [InlineData("x")]
    [InlineData("")]
    public void OnlyDataFiles_AreWritten(string name)
    {
        Assert.Throws<UserFacingException>(() => Writer(At("desktop")).Write(name, [1]));
        Assert.False(Directory.Exists(At("desktop")));
    }

    [Fact]
    public void EmptyAndHugeFiles_AreRejected()
    {
        Assert.Throws<UserFacingException>(() => Writer(At("desktop")).Write("a.xlsx", []));
        Assert.Throws<UserFacingException>(() => Writer(At("desktop")).Write("a.xlsx", new byte[ExportWriter.MaxBytes + 1]));
        Assert.True(ExportWriter.Sanitize(new string('ف', 500) + ".xlsx").Name.Length <= 120);
    }

    [Fact]
    public void BlockedDesktop_FallsBackToTheNextFolder()
    {
        File.WriteAllText(At("blocked"), "");
        Assert.Equal(At("documents", "a.xlsx"), Writer(null, At("blocked"), At("documents")).Write("a.xlsx", [1]));
        Assert.Throws<UserFacingException>(() => Writer(At("blocked")).Write("a.xlsx", [1]));
    }
}
