using System.Text.Json;
using BaleDay.Desktop.Bridge;
using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Tests;

public sealed class BridgeDispatcherTests : TempFolder
{
    private readonly BridgeDispatcher _bridge;

    public BridgeDispatcherTests()
    {
        _bridge = new BridgeDispatcher(new DocumentStore(Root, null, Log), new PhotoStore(Root, null, Log), new ExportWriter(At("tmp"), [At("desktop")], Log), Log);
        _ = _bridge.Initialize();
    }

    private async Task<JsonElement> Call(string op, object? args = null, string id = "r1")
    {
        var reply = JsonDocument.Parse((await _bridge.HandleAsync(JsonSerializer.Serialize(new { id, op, args })))!).RootElement;
        Assert.Equal(id, reply.GetProperty("id").GetString());
        return reply;
    }

    private static void Ok(JsonElement reply) => Assert.True(reply.GetProperty("ok").GetBoolean(), reply.GetRawText());

    private static string Error(JsonElement reply)
    {
        Assert.False(reply.GetProperty("ok").GetBoolean());
        var error = reply.GetProperty("error").GetString()!;
        Assert.Contains(error, c => c is >= 'آ' and <= 'ی');
        return error;
    }

    [Fact]
    public async Task RoundTrip()
    {
        Ok(await Call("save", new { docId = "d1", text = Doc("d1", "فرش «نو»") }));
        Assert.Equal(Doc("d1", "فرش «نو»"), (await Call("load", new { docId = "d1" })).GetProperty("result").GetString());
        Assert.Equal(1, (await Call("list")).GetProperty("result").GetProperty("texts").GetArrayLength());
        var exported = (await Call("export", new { fileName = "a.xlsx", base64 = Convert.ToBase64String([1, 2, 3]) })).GetProperty("result").GetString()!;
        Assert.Equal([1, 2, 3], File.ReadAllBytes(exported));
        Ok(await Call("remove", new { docId = "d1" }));
        Assert.Equal(JsonValueKind.Null, (await Call("load", new { docId = "d1" })).GetProperty("result").ValueKind);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{")]
    [InlineData("null")]
    [InlineData("[1]")]
    [InlineData("\"save\"")]
    [InlineData("{}")]
    [InlineData("""{"op":"list"}""")]
    [InlineData("""{"id":5,"op":"list"}""")]
    [InlineData("""{"id":"","op":"list"}""")]
    [InlineData("""{"id":"\ud800","op":"list"}""")]
    public async Task MessagesWithoutAUsableId_AreIgnored(string message) => Assert.Null(await _bridge.HandleAsync(message));

    [Theory]
    [InlineData("""{"id":"r"}""")]
    [InlineData("""{"id":"r","op":5}""")]
    [InlineData("""{"id":"r","op":"LIST"}""")]
    [InlineData("""{"id":"r","op":"delete"}""")]
    [InlineData("""{"id":"r","op":"save"}""")]
    [InlineData("""{"id":"r","op":"save","args":[]}""")]
    [InlineData("""{"id":"r","op":"save","args":{"docId":"d1"}}""")]
    [InlineData("""{"id":"r","op":"save","args":{"docId":"d1","text":{"doc":{}}}}""")]
    [InlineData("""{"id":"r","op":"save","args":{"docId":"../d1","text":"{}"}}""")]
    [InlineData("""{"id":"r","op":"load","args":{"docId":"..\\..\\x"}}""")]
    [InlineData("""{"id":"r","op":"export","args":{"fileName":"a.xlsx"}}""")]
    [InlineData("""{"id":"r","op":"export","args":{"fileName":"a.xlsx","base64":"***"}}""")]
    [InlineData("""{"id":"r","op":"export","args":{"fileName":"a.exe","base64":"AAAA"}}""")]
    public async Task BadRequests_GetAPersianError(string message)
        => Error(JsonDocument.Parse((await _bridge.HandleAsync(message))!).RootElement);

    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 1, 2, 0xFF, 0xD9];

    [Fact]
    public async Task Photos_RoundTrip_AndExportAsAFolder_CountingMissingOnes()
    {
        Ok(await Call("photoSave", new { docId = "d1", photoId = "p1", base64 = Convert.ToBase64String(Jpeg) }));
        Assert.Equal(Jpeg, (await Call("photoLoad", new { docId = "d1", photoId = "p1" })).GetProperty("result").GetBytesFromBase64());
        Assert.Equal(JsonValueKind.Null, (await Call("photoLoad", new { docId = "d1", photoId = "p2" })).GetProperty("result").ValueKind);

        var files = new[] { new { photoId = "p1", fileName = "عدل 1 - 1.jpg" }, new { photoId = "p2", fileName = "عدل 1 - 2.jpg" }, new { photoId = "../p", fileName = "x.jpg" } };
        foreach (var folder in new[] { "عکس‌ها", "عکس‌ها (2)" })
        {
            var result = (await Call("photoExport", new { docId = "d1", name = "عکس‌ها", files })).GetProperty("result");
            Assert.Equal(At("desktop", folder), result.GetProperty("path").GetString());
            Assert.Equal(2, result.GetProperty("missing").GetInt32());
            var file = Assert.Single(Directory.GetFiles(At("desktop", folder)));
            Assert.Equal("عدل 1 - 1.jpg", Path.GetFileName(file));
            Assert.Equal(Jpeg, File.ReadAllBytes(file));
        }

        Assert.False(_bridge.LastSaveFailed);
    }

    [Theory]
    [InlineData("""{"id":"r","op":"photoSave","args":{"docId":"d1","photoId":"p1","base64":"AAAA"}}""")]
    [InlineData("""{"id":"r","op":"photoSave","args":{"docId":"d1","photoId":"../p1","base64":"/9j/AP/Z"}}""")]
    [InlineData("""{"id":"r","op":"photoSave","args":{"docId":"d1","photoId":"p1"}}""")]
    [InlineData("""{"id":"r","op":"photoLoad","args":{"docId":"..","photoId":"p1"}}""")]
    [InlineData("""{"id":"r","op":"photoExport","args":{"docId":"d1","name":"x"}}""")]
    [InlineData("""{"id":"r","op":"photoExport","args":{"docId":"d1","name":"x","files":[5]}}""")]
    public async Task BadPhotoRequests_GetAPersianError_AndNeverMarkTheNotebookUnsaved(string message)
    {
        Error(JsonDocument.Parse((await _bridge.HandleAsync(message))!).RootElement);
        Assert.False(_bridge.LastSaveFailed);
    }

    [Fact]
    public async Task Photos_FollowARemovedNotebook()
    {
        Ok(await Call("save", new { docId = "d1", text = Doc("d1") }));
        Ok(await Call("photoSave", new { docId = "d1", photoId = "p1", base64 = Convert.ToBase64String(Jpeg) }));
        Ok(await Call("remove", new { docId = "d1" }));
        // در همان صف عکس‌هاست، پس این پاسخ بعد از جابه‌جایی می‌آید
        Assert.Equal(JsonValueKind.Null, (await Call("photoLoad", new { docId = "d1", photoId = "p1" })).GetProperty("result").ValueKind);
        Assert.Single(Directory.GetFiles(At("deleted"), "p1.jpg", SearchOption.AllDirectories));
    }

    [Fact]
    public async Task UnreadableNotebook_IsNamedInTheList()
    {
        Ok(await Call("save", new { docId = "good", text = Doc("good") }));
        File.WriteAllText(At("docs", "bad.json"), "{");
        var result = (await Call("list")).GetProperty("result");
        Assert.Equal(Doc("good"), Assert.Single(result.GetProperty("texts").EnumerateArray()).GetString());
        Assert.Equal("bad", Assert.Single(result.GetProperty("unreadable").EnumerateArray()).GetString());
    }

    /// <summary>فرستنده منتظر پاسخ قبلی نمی‌ماند؛ باز هم ترتیب نوشتن همان ترتیب رسیدن است و آخری می‌ماند.</summary>
    [Fact]
    public async Task ConcurrentSaves_LandInOrder()
    {
        var saves = Enumerable.Range(0, 200).Select(i => Call("save", new { docId = "d1", text = Doc("d1", i.ToString()) }, $"s{i}")).ToList();
        var load = Call("load", new { docId = "d1" });
        foreach (var save in saves)
            Ok(await save);

        Assert.Equal(Doc("d1", "199"), (await load).GetProperty("result").GetString());
        Assert.Equal(0, _bridge.Pending);
        var newest = Directory.GetFiles(At("history", "d1")).Order(StringComparer.Ordinal).TakeLast(30).Select(File.ReadAllText);
        Assert.Equal(Enumerable.Range(170, 30).Select(i => Doc("d1", i.ToString())), newest);
    }

    [Fact]
    public async Task FailedSave_IsRemembered_UntilOneSucceeds()
    {
        Ok(await Call("save", new { docId = "d1", text = Doc("d1") }));
        Assert.False(_bridge.LastSaveFailed);
        File.SetAttributes(At("docs", "d1.json"), FileAttributes.ReadOnly);

        Assert.Equal("ویندوز اجازهٔ نوشتن فایل را نداد.", Error(await Call("save", new { docId = "d1", text = Doc("d1", "دو") })));
        Assert.True(_bridge.LastSaveFailed);

        File.SetAttributes(At("docs", "d1.json"), FileAttributes.Normal);
        Ok(await Call("save", new { docId = "d1", text = Doc("d1", "دو") }));
        Assert.False(_bridge.LastSaveFailed);
    }
}
