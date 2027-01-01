using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using RugsManagment.IntegrationTests.P1;
using RugsManagment.IntegrationTests.P2;
using RugsManagment.IntegrationTests.P3;
using RugsManagment.IntegrationTests.Support;
using static RugsManagment.IntegrationTests.P2.P2Http;

namespace RugsManagment.IntegrationTests.PreviousNo;

/// <summary>«شمارهٔ قبلی» از ثبت و ورود اکسل تا پیدا شدن فرش با همان شماره.</summary>
public sealed class PreviousNoTests(RugsWebFactory factory) : IClassFixture<RugsWebFactory>
{
    private const string Key = "rug.previousNo";

    // ── ثبت و ویرایش ───────────────────────────────────────────────────────

    [PostgresFact]
    public async Task CreateAndEdit_KeepItAsFreeText_AndNeverFillItByThemselves()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);

        var rug = await CreateAsync(merchant, "3778", " ۱۲/الف   ٤٥ ");
        Assert.Equal("12/الف 45", Previous(rug));
        Assert.Null(Previous(await CreateAsync(merchant, "3779", null)));
        Assert.Equal("12/الف 45", Previous(await CreateAsync(merchant, "3780", "12/الف 45"))); // تکراری آزاد است

        var url = $"/api/rugs/{Id(rug)}";
        var edited = await SendAsync(merchant, HttpMethod.Put, url, new { version = Version(rug), values = Values((Key, "۹۰۰")) });
        Assert.Equal(("900", "3778"), (Previous(edited), edited.GetProperty("serialNo").GetString()));
        // ویرایش فیلد دیگر به آن دست نمی‌زند؛ نسخهٔ کهنه هم مثل بقیهٔ فیلدها ۴۰۹ است
        var other = await SendAsync(merchant, HttpMethod.Put, url, new { version = Version(edited), values = Values(("rug.pattern", "ساده")) });
        Assert.Equal("900", Previous(other));
        await SendAsync(merchant, HttpMethod.Put, url, new { version = Version(rug), values = Values((Key, "1")) }, HttpStatusCode.Conflict);

        var tooLong = await SendAsync(merchant, HttpMethod.Put, url,
            new { version = Version(other), values = Values((Key, new string('7', 61))) }, HttpStatusCode.BadRequest);
        Assert.Contains(Key, tooLong.ToString());
        Assert.Null(Previous(await SendAsync(merchant, HttpMethod.Put, url, new { version = Version(other), values = Values((Key, "  ")) })));
    }

    [PostgresFact]
    public async Task QuickEntryGrid_SavesIt()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var saved = await P3Grid.SaveAsync(merchant,
            [P3Op.New(("rug.serial", "41"), ("rug.intakeLength", 2m), ("rug.intakeWidth", 1m), (Key, "۷۷۰"))]);
        P3Grid.AllSaved(saved);
        Assert.Equal("770", Previous(await GetJsonAsync(merchant, $"/api/rugs/{P3Grid.RugId(P3Grid.Results(saved)[0])}")));
    }

    // ── جستجو ──────────────────────────────────────────────────────────────

    [PostgresFact]
    public async Task Search_FindsTheRugByItsOldNumber_InAnyDigits_OnlyInItsOwnWorkshop()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        var stranger = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        using var other = P1Client.As(factory, stranger.Merchant);
        var rug = await CreateAsync(merchant, "11", "98765/ب");
        await CreateAsync(merchant, "12", null);

        foreach (var typed in new[] { "98765", "۹۸۷۶۵", "٩٨٧٦٥/ب" })
        {
            var hit = Assert.Single(await SearchAsync(merchant, typed));
            Assert.Equal((Id(rug), "98765/ب"), (Id(hit), Previous(hit)));
            Assert.Empty(await SearchAsync(other, typed));
        }

        // فهرست فرش و صفحهٔ فرش نشان می‌دهند چرا پیدا شد
        using var page = factory.CreateClientAs(tenant.Merchant);
        var list = WebUtility.HtmlDecode(await page.GetStringAsync("/Rugs?search=" + Uri.EscapeDataString("۹۸۷۶۵")));
        Assert.Contains("قبلی: <bdi>۹۸۷۶۵/ب</bdi>", list);
        Assert.Contains($"/Rugs/Details/{Id(rug)}", list);
        var details = WebUtility.HtmlDecode(await page.GetStringAsync($"/Rugs/Details/{Id(rug)}"));
        Assert.Contains("شمارهٔ قبلی", details);
        Assert.Contains("<bdi>۹۸۷۶۵/ب</bdi>", details);
    }

    // ── ورود از اکسل ───────────────────────────────────────────────────────

    /// <summary>فرش تازه شماره را می‌گیرد، جای خالی پر می‌شود، شمارهٔ متفاوت هشدار می‌گیرد و می‌ماند؛ «برگردان» همه را پس می‌گیرد.</summary>
    [PostgresFact]
    public async Task Import_CreatesFillsAndWarns_AndUndoPutsEverythingBack()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var empty = Id(await CreateAsync(merchant, "101", null));
        var different = Id(await CreateAsync(merchant, "102", "old-102"));
        var same = Id(await CreateAsync(merchant, "103", "503"));

        var (job, preview) = await PreviewAsync(merchant, withColumn: true,
            ["101", "۵۰۱"], ["102", "502"], ["103", "۵۰۳"], ["104", " ۵۰۴  / الف "], ["105", ""]);
        Assert.Equal(0, preview.GetProperty("counts").GetProperty("errors").GetInt32());
        Assert.Equal(3, preview.GetProperty("counts").GetProperty("attach").GetInt32());
        var warned = Assert.Single(preview.GetProperty("rows").EnumerateArray(), r => r.GetProperty("issues").EnumerateArray()
            .Any(i => i.GetProperty("code").GetString() == "W_PREVIOUS_NO_DIFFERENT"));
        Assert.Equal("102", warned.GetProperty("values").GetProperty("serial").GetString());

        var result = await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{job}/commit", new { saveMapping = false, version = Version(preview) });
        Assert.Equal((2, 3), (result.GetProperty("createdRugs").GetInt32(), result.GetProperty("attachedRugs").GetInt32()));
        Assert.Equal(["501", "old-102", "503", "504 / الف", null], await StoredAsync(tenant.TenantId));
        Assert.Equal("104", Assert.Single(await SearchAsync(merchant, "۵۰۴")).GetProperty("serialNo").GetString());

        Assert.True((await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{job}/undo", new { })).GetProperty("ok").GetBoolean());
        Assert.Null(Previous(await GetJsonAsync(merchant, $"/api/rugs/{empty}")));
        Assert.Equal("old-102", Previous(await GetJsonAsync(merchant, $"/api/rugs/{different}")));
        Assert.Equal("503", Previous(await GetJsonAsync(merchant, $"/api/rugs/{same}")));
    }

    [PostgresFact]
    public async Task Import_WithoutTheColumn_LeavesTheOldNumberAlone()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        await CreateAsync(merchant, "101", "old-101");
        var (job, preview) = await PreviewAsync(merchant, withColumn: false, ["101", ""], ["102", ""]);
        Assert.DoesNotContain("PREVIOUS_NO", preview.ToString());
        await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{job}/commit", new { saveMapping = false, version = Version(preview) });
        Assert.Equal(["old-101", null], await StoredAsync(tenant.TenantId));
    }

    // ── خروجی ──────────────────────────────────────────────────────────────

    [PostgresFact]
    public async Task Exports_TheRugListHasIt_TheDeclarationDoesNot()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var (job, preview) = await PreviewAsync(merchant, withColumn: true, ["201", "PN-201"]);
        var result = await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{job}/commit", new { saveMapping = false, version = Version(preview) });
        var rugId = Id(Assert.Single(await SearchAsync(merchant, "PN-201")));

        var tokens = await AntiforgeryHelper.FetchAsync(merchant.Http, "/Account/Profile");
        using var request = new HttpRequestMessage(HttpMethod.Post, "/documents/rugs.xlsx")
        {
            Content = new FormUrlEncodedContent([new("rugIds", rugId.ToString()), new("__RequestVerificationToken", tokens.FormToken)])
        };
        if (tokens.CookieHeader.Length > 0) request.Headers.Add("Cookie", tokens.CookieHeader);
        using var list = await merchant.Http.SendAsync(request);
        Assert.Contains("PN-201", await TextsAsync(list));

        using var declaration = await merchant.GetAsync($"/shipments/{result.GetProperty("shipmentId").GetGuid()}/export.xlsx");
        var texts = await TextsAsync(declaration);
        Assert.Contains("201", texts);
        Assert.DoesNotContain("PN-201", texts);
    }

    // ── کمکی‌ها ────────────────────────────────────────────────────────────

    private static Task<JsonElement> CreateAsync(P1Client client, string serial, string? previousNo)
        => CreateRugAsync(client, Values(("rug.serial", serial), ("rug.intakeLength", 2m), ("rug.intakeWidth", 1m), (Key, previousNo)));

    private static string? Previous(JsonElement rug) => rug.GetProperty("previousNo").GetString();

    private static async Task<List<JsonElement>> SearchAsync(P1Client client, string text)
        => (await GetJsonAsync(client, "/api/rugs?search=" + Uri.EscapeDataString(text))).GetProperty("items").EnumerateArray().ToList();

    /// <summary>شمارهٔ قبلیِ همهٔ فرش‌های کارگاه به ترتیب شماره، همان‌طور که در دیتابیس است.</summary>
    private async Task<List<string?>> StoredAsync(Guid tenantId)
    {
        await using var db = factory.CreateDbContext();
        return await db.Rugs.IgnoreQueryFilters().Where(r => r.TenantId == tenantId).OrderBy(r => r.SerialSort).Select(r => r.PreviousNo).ToListAsync();
    }

    /// <summary>یک فایل کوچک با یک نگله؛ هر ردیف (شماره، شمارهٔ قبلی).</summary>
    private static async Task<(Guid Job, JsonElement Preview)> PreviewAsync(P1Client client, bool withColumn, params string[][] rugs)
    {
        using var book = new XLWorkbook();
        var sheet = book.AddWorksheet("Sheet1");
        string[] header = ["نگله", "شماره", "نقشه", "محل بافت", "طول", "عرض", "شماره قبلی"];
        for (var c = 0; c < header.Length - (withColumn ? 0 : 1); c++) sheet.Cell(1, c + 1).Value = header[c];
        for (var i = 0; i < rugs.Length; i++)
        {
            sheet.Cell(i + 2, 1).Value = 1;
            sheet.Cell(i + 2, 2).Value = rugs[i][0];
            sheet.Cell(i + 2, 3).Value = "ساده";
            sheet.Cell(i + 2, 4).Value = "گبه";
            sheet.Cell(i + 2, 5).Value = 2;
            sheet.Cell(i + 2, 6).Value = 1;
            if (withColumn) sheet.Cell(i + 2, 7).Value = rugs[i][1];
        }
        using var bytes = new MemoryStream();
        book.SaveAs(bytes);

        var tokens = await AntiforgeryHelper.FetchAsync(client.Http, "/Account/Profile");
        var file = new ByteArrayContent(bytes.ToArray());
        file.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        using var body = new MultipartFormDataContent { { file, "file", "previous-no.xlsx" } };
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/imports") { Content = body };
        request.Headers.Add("X-CSRF-TOKEN", tokens.FormToken);
        if (tokens.CookieHeader.Length > 0) request.Headers.Add("Cookie", tokens.CookieHeader);
        using var response = await client.Http.SendAsync(request);
        var job = Id(await JsonAsync(response));
        return (job, await SendAsync(client, HttpMethod.Post, $"/api/imports/{job}/preview", new { sheet = "Sheet1" }));
    }

    private static async Task<List<string>> TextsAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var book = new XLWorkbook(new MemoryStream(await response.Content.ReadAsByteArrayAsync()));
        return book.Worksheets.SelectMany(s => s.CellsUsed()).Select(c => c.GetString()).ToList();
    }
}

/// <summary>خود migration: ستونِ nullable و نمایهٔ غیریکتای جزئی، بی دست زدن به ردیف‌های موجود.</summary>
public sealed class PreviousNoMigrationTests(MigratedTestDatabase database) : IClassFixture<MigratedTestDatabase>
{
    [PostgresFact]
    public async Task Column_IsNullable_AndTheIndexIsPartialAndNotUnique()
    {
        await using var connection = new NpgsqlConnection(database.ConnectionString);
        await connection.OpenAsync();
        Assert.Equal("YES varchar 60", await ScalarAsync(connection,
            "SELECT is_nullable || ' ' || udt_name || ' ' || character_maximum_length FROM information_schema.columns WHERE table_name = 'Rugs' AND column_name = 'PreviousNo'"));
        Assert.Equal("CREATE INDEX \"IX_Rugs_TenantId_PreviousNo\" ON public.\"Rugs\" USING btree (\"TenantId\", \"PreviousNo\") WHERE (\"PreviousNo\" IS NOT NULL)",
            await ScalarAsync(connection, "SELECT indexdef FROM pg_indexes WHERE indexname = 'IX_Rugs_TenantId_PreviousNo'"));
    }

    private static async Task<string?> ScalarAsync(NpgsqlConnection connection, string sql)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        return (string?)await command.ExecuteScalarAsync();
    }
}
