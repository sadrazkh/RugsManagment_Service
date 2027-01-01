using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RugsManagment.Domain.Entities;
using RugsManagment.IntegrationTests.P1;
using RugsManagment.IntegrationTests.P2;
using RugsManagment.IntegrationTests.Support;
using static RugsManagment.IntegrationTests.P2.P2Http;

namespace RugsManagment.IntegrationTests.BaleDay;

/// <summary>
/// «دفتر عدل‌بندی» تا خودِ محموله: فایلی که <c>baleday/xlsx.ts</c> می‌سازد (<c>tests/fixtures/baleday-sample.xlsx</c>؛ برابری
/// بایت‌به‌بایتش را <c>xlsx.spec.ts</c> نگه می‌دارد) از همان درخواست‌هایی می‌گذرد که <c>baleday/send.ts</c> می‌فرستد. اگر
/// واردکننده یا قالب دفتر عوض شود و دیگر با هم نخوانند، این‌جا می‌شکند نه روز عدل‌بندی.
/// </summary>
public sealed class BaleDayTests(RugsWebFactory factory) : IClassFixture<RugsWebFactory>
{
    /// <summary>همان گزینه‌های send.ts: محمولهٔ اظهار، و فرشی که از قبل در انبار است وصل شود.</summary>
    private static readonly object SendOptions = new { mode = 0, existingSerialPolicy = 0 };

    // ── فایل ───────────────────────────────────────────────────────────────

    [PostgresFact]
    public async Task NotebookFile_BecomesTheSameBalesRugsAndSizes()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);

        var job = await UploadAsync(merchant);
        Assert.Equal("2026-09-06", job.GetProperty("titleDate").GetString());
        var preview = await PreviewAsync(merchant, job);

        var counts = preview.GetProperty("counts");
        Assert.Equal(0, counts.GetProperty("errors").GetInt32());
        Assert.Equal(8, counts.GetProperty("lines").GetInt32());
        Assert.Equal(66, counts.GetProperty("pieces").GetInt32());
        Assert.Equal(3, counts.GetProperty("bales").GetInt32());
        Assert.Equal(77.71m, Dec(counts, "areaM2"));

        // جمع ردیف‌ها، پانویس هر عدل و جدول آخر صفحه هر سه یکی‌اند
        var reconciliation = preview.GetProperty("reconciliation").EnumerateArray().ToList();
        Assert.Equal(
            [(1, 4, 13.51m), (2, 12, 56.20m), (5, 50, 8.00m)],
            reconciliation.Select(r => (r.GetProperty("bale").GetInt32(), r.GetProperty("pieces").GetInt32(), Dec(r, "area"))));
        Assert.All(reconciliation, r =>
        {
            Assert.True(r.GetProperty("ok").GetBoolean(), r.ToString());
            Assert.Equal(r.GetProperty("pieces").GetInt32(), r.GetProperty("footerPieces").GetInt32());
            Assert.Equal(r.GetProperty("pieces").GetInt32(), r.GetProperty("summaryPieces").GetInt32());
            Assert.Equal(Dec(r, "area"), Dec(r, "footerArea"));
            Assert.Equal(Dec(r, "area"), Dec(r, "summaryArea"));
        });

        var result = await CommitAsync(merchant, job, preview);
        Assert.Equal(8, result.GetProperty("createdRugs").GetInt32());

        await using var db = factory.CreateDbContext();
        var shipmentId = result.GetProperty("shipmentId").GetGuid();
        var shipment = await db.Set<Shipment>().IgnoreQueryFilters().AsNoTracking().SingleAsync(s => s.Id == shipmentId);
        Assert.Equal(new DateOnly(2026, 9, 6), shipment.DocumentDate);

        var lines = await LinesAsync(db, shipmentId);
        Assert.Equal(
            [
                (1, "3778", 1, 2.08m, 2.10m), (1, "3779", 1, 2.30m, 1.71m), (1, "3780", 1, 2.00m, 1.45m), (1, "3781", 1, 1.88m, 1.23m),
                (2, "3985 - 4003", 10, 0.40m, 0.60m), (2, "A-12", 1, 2.30m, 1.65m), (2, "0123", 1, 12.50m, 4.00m),
                (5, "3911 - 3960", 50, 0.40m, 0.40m)
            ],
            lines.Select(l => (l.Bale.Number, l.Rug.SerialNo!, l.Rug.Quantity, l.Rug.FinalLength!.Value, l.Rug.FinalWidth!.Value)));

        // هر پنج مشخصهٔ هر ردیف همان‌طور که در دفتر نوشته شده می‌نشیند: رنگ متن، رنگ حاشیه، نقشه، محل بافت، جنس. خانهٔ خالی
        // خالی می‌ماند و متنی که شبیه پانویس، فرمول یا تگ است هم دست نمی‌خورد
        Assert.Equal(
            [
                ("3778", "سفید", "سفید", "ساده", "گبه", "پشم"), ("3779", "سفید", "سفید", "ساده", "گبه", "پشم"),
                ("3780", "زرد", "زرد", "ساده", "گبه", "پشم"), ("3781", "لاکی", "لاکی", "ساده", "گبه", "پشم"),
                ("3985 - 4003", "", "", "طرح‌دار", "نائین ۹ لا", "پشم ۲"), ("A-12", "", "", "", "", ""),
                ("0123", "<گل> & \"برگ\"", "", "=1+1", "عدل، شماره ۷", ""),
                ("3911 - 3960", "", "", "", "خراسان تجاری", "پشم و ابریشم")
            ],
            lines.Select(l => (l.Rug.SerialNo!, Custom(l.Rug, "bg_color"), Custom(l.Rug, "border_color"),
                l.Rug.Pattern ?? "", l.Rug.Origin ?? "", l.Rug.Material ?? "")));
    }

    /// <summary>ستون اختیاری «شماره قبلی» به پروندهٔ فرش می‌رسد و هیچ چیز دیگر فایل را جابه‌جا نمی‌کند.</summary>
    [PostgresFact]
    public async Task PreviousNumberColumn_IsStoredAsText_AndChangesNothingElse()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);

        var job = await UploadAsync(merchant, "baleday-prevno.xlsx");
        var preview = await PreviewAsync(merchant, job);
        var counts = preview.GetProperty("counts");
        Assert.Equal((0, 8, 66, 77.71m), (counts.GetProperty("errors").GetInt32(), counts.GetProperty("lines").GetInt32(),
            counts.GetProperty("pieces").GetInt32(), Dec(counts, "areaM2")));
        Assert.All(preview.GetProperty("reconciliation").EnumerateArray(), r => Assert.True(r.GetProperty("ok").GetBoolean(), r.ToString()));
        var result = await CommitAsync(merchant, job, preview);

        await using var db = factory.CreateDbContext();
        var lines = await LinesAsync(db, result.GetProperty("shipmentId").GetGuid());
        Assert.Equal(
            [("3778", "0045"), ("3985 - 4003", "12/الف 45"), ("0123", "778")],
            lines.Where(l => l.Rug.PreviousNo is not null).Select(l => (l.Rug.SerialNo!, l.Rug.PreviousNo!)));
    }

    /// <summary>دفتر ستون دلار ندارد؛ نرخ باید از جدول ارزش گمرکی خود سامانه بیاید، نه صفر و نه نرخ دستیِ قفل‌شده.</summary>
    [PostgresFact]
    public async Task DollarRates_ComeFromTheWorkshopTable()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var table = await GetJsonAsync(merchant, "/api/declared-values");
        await SendAsync(merchant, HttpMethod.Post, "/api/declared-values",
            new { keyValue = "گبه", usdPerM2 = 45m, stamp = table.GetProperty("stamp").GetInt32() });

        var job = await UploadAsync(merchant);
        var result = await CommitAsync(merchant, job, await PreviewAsync(merchant, job));

        await using var db = factory.CreateDbContext();
        var lines = await LinesAsync(db, result.GetProperty("shipmentId").GetGuid());
        var gabbeh = lines.Where(l => l.Bale.Number == 1).ToList();
        Assert.Equal(4, gabbeh.Count);
        Assert.All(gabbeh, l =>
        {
            Assert.Null(l.UsdPerM2Override);
            Assert.Equal(45m, l.Value!.UsdPerM2);
        });
    }

    /// <summary>فرشی که پیش‌تر در انبار ثبت شده همان می‌ماند و اندازهٔ نهایی‌اش از دفتر می‌آید؛ فرش دومی ساخته نمی‌شود.</summary>
    [PostgresFact]
    public async Task RugAlreadyInStock_IsAttachedWithTheNotebookSize()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var existing = Id(await CreateRugAsync(merchant,
            Values(("rug.serial", "3778"), ("rug.intakeLength", 3m), ("rug.intakeWidth", 2m))));

        var job = await UploadAsync(merchant);
        var preview = await PreviewAsync(merchant, job);
        Assert.Equal(0, preview.GetProperty("counts").GetProperty("errors").GetInt32());
        var result = await CommitAsync(merchant, job, preview);
        Assert.Equal(1, result.GetProperty("attachedRugs").GetInt32());
        Assert.Equal(7, result.GetProperty("createdRugs").GetInt32());

        await using var db = factory.CreateDbContext();
        var rug = await db.Rugs.IgnoreQueryFilters().AsNoTracking().SingleAsync(r => r.TenantId == tenant.TenantId && r.SerialNo == "3778");
        Assert.Equal(existing, rug.Id);
        Assert.Equal((3m, 2m, 2.08m, 2.10m), (rug.IntakeLength, rug.IntakeWidth, rug.FinalLength, rug.FinalWidth));
    }

    // ── ارسال دوباره ───────────────────────────────────────────────────────

    /// <summary>جواب ثبت نرسید و کاربر دوباره فرستاد: هر سه سدی که send.ts به آن تکیه دارد واقعاً هستند.</summary>
    [PostgresFact]
    public async Task SendingTheSameNotebookAgain_NeverMakesASecondShipment()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);

        var job = await UploadAsync(merchant);
        var url = $"/api/baleday/imports/{Id(job)}";
        AssertImport(await GetJsonAsync(merchant, url), status: 0, shipment: null);
        var preview = await PreviewAsync(merchant, job);
        AssertImport(await GetJsonAsync(merchant, url), status: 1, shipment: null);
        var result = await CommitAsync(merchant, job, preview);
        AssertImport(await GetJsonAsync(merchant, url), status: 2, shipment: result);

        // ۱) تکرار همان ثبت ۴۰۹ است
        await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{Id(job)}/commit",
            new { saveMapping = false, version = Version(preview) }, HttpStatusCode.Conflict);
        // ۲) فایل یکسان شناخته می‌شود و به همان ورود اشاره می‌کند
        var again = await UploadAsync(merchant);
        Assert.Equal(Id(job), again.GetProperty("duplicateOf").GetProperty("id").GetGuid());
        // ۳) و اگر کسی باز هم جلو برود، همهٔ شماره‌ها در محمولهٔ قبلی‌اند
        var blocked = await PreviewAsync(merchant, again);
        Assert.Equal(8, blocked.GetProperty("counts").GetProperty("errors").GetInt32());
        Assert.All(blocked.GetProperty("rows").EnumerateArray().Where(r => r.GetProperty("issues").EnumerateArray().Any(IsError)),
            r => Assert.Equal("E_SERIAL_EXISTS", r.GetProperty("issues").EnumerateArray().Single(IsError).GetProperty("code").GetString()));
        await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{Id(again)}/commit",
            new { saveMapping = false, version = Version(blocked) }, HttpStatusCode.BadRequest);

        await using (var db = factory.CreateDbContext())
            Assert.Equal(1, await db.Set<Shipment>().IgnoreQueryFilters().CountAsync(s => s.TenantId == tenant.TenantId));

        // ورودی که برگردانده شد دیگر محموله ندارد، پس همان دفتر دوباره فرستادنی است
        await SendAsync(merchant, HttpMethod.Post, $"/api/imports/{Id(job)}/undo", new { });
        AssertImport(await GetJsonAsync(merchant, url), status: 3, shipment: null);
        var third = await UploadAsync(merchant);
        await CommitAsync(merchant, third, await PreviewAsync(merchant, third));
    }

    [PostgresFact]
    public async Task ImportStatus_OfAnotherWorkshop_Is404()
    {
        var owner = await P2Tenant.CreateAsync(factory);
        var stranger = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, owner.Merchant);
        using var other = P1Client.As(factory, stranger.Merchant);

        var job = await UploadAsync(merchant);
        await GetJsonAsync(other, $"/api/baleday/imports/{Id(job)}", HttpStatusCode.NotFound);
        await GetJsonAsync(other, $"/api/baleday/imports/{Guid.NewGuid()}", HttpStatusCode.NotFound);
    }

    // ── عکس‌ها ─────────────────────────────────────────────────────────────

    /// <summary>
    /// همان راه <c>baleday/photoUpload.ts</c>: فرش از روی شماره در نگله‌های محموله پیدا می‌شود و عکس به گالری‌اش می‌رود. تکراری
    /// نشدن به این بند است که سامانه بایت‌ها را دست‌نخورده نگه دارد و اندازهٔ درست را بگوید؛ اگر روزی عکس را از نو فشرده کند،
    /// این‌جا می‌شکند نه با عکس‌های دوتایی در گالری.
    /// </summary>
    [PostgresFact]
    public async Task Photo_ReachesTheRugOfTheShipment_WithItsExactBytes()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var job = await UploadAsync(merchant);
        var result = await CommitAsync(merchant, job, await PreviewAsync(merchant, job));

        var bales = await GetJsonAsync(merchant, $"/api/shipments/{result.GetProperty("shipmentId").GetGuid()}/bales");
        var row = bales.EnumerateArray().SelectMany(b => b.GetProperty("rows").EnumerateArray())
            .Single(l => l.GetProperty("serial").GetString() == "3911 - 3960");
        Assert.Equal(5, row.GetProperty("baleNumber").GetInt32());
        var gallery = $"/api/rugs/{row.GetProperty("rugId").GetGuid()}/images";

        byte[] jpeg = [0xFF, 0xD8, 0xFF, 0xE0, .. Enumerable.Range(0, 5000).Select(i => (byte)(i * 7))];
        using (var response = await PostPhotoAsync(merchant, gallery, jpeg))
            await JsonAsync(response);

        var image = Assert.Single((await GetJsonAsync(merchant, gallery)).EnumerateArray());
        Assert.Equal(jpeg.Length, image.GetProperty("sizeBytes").GetInt64());
        using (var stored = await merchant.GetAsync(image.GetProperty("url").GetString()!))
            Assert.Equal(jpeg, await stored.Content.ReadAsByteArrayAsync());

        // انباردار هم عکس می‌گذارد؛ کارگاه دیگر این فرش را نمی‌بیند
        using var op = P1Client.As(factory, tenant.Operator);
        using (var response = await PostPhotoAsync(op, gallery, [.. jpeg, 1]))
            await JsonAsync(response);
        using var stranger = P1Client.As(factory, (await P2Tenant.CreateAsync(factory)).Merchant);
        using (var response = await PostPhotoAsync(stranger, gallery, jpeg))
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(2, (await GetJsonAsync(merchant, gallery)).GetArrayLength());
    }

    [PostgresFact]
    public async Task ShipmentPage_OffersThePhotoImport_OnlyWhenItHasRugs()
    {
        const string island = "data-island=\"baleday-photos\"";
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = P1Client.As(factory, tenant.Merchant);
        var empty = Id(await SendAsync(merchant, HttpMethod.Post, "/api/shipments", new { }));
        var job = await UploadAsync(merchant);
        var full = (await CommitAsync(merchant, job, await PreviewAsync(merchant, job))).GetProperty("shipmentId").GetGuid();

        using var page = factory.CreateClientAs(tenant.Merchant);
        Assert.Contains(island, await page.GetStringAsync($"/Shipments/{full}?tab=bales"));
        Assert.DoesNotContain(island, await page.GetStringAsync($"/Shipments/{empty}?tab=bales"));
    }

    // ── دسترسی ─────────────────────────────────────────────────────────────

    [PostgresFact]
    public async Task Session_TellsApartSignedOutForbiddenAndReady()
    {
        var tenant = await P2Tenant.CreateAsync(factory);
        using var anonymous = factory.CreateRawClient();
        using (var response = await anonymous.GetAsync("/api/baleday/session"))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);

        using var op = factory.CreateClientAs(tenant.Operator);
        using (var response = await op.GetAsync("/api/baleday/session"))
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);

        foreach (var who in new[] { tenant.Admin, tenant.Merchant })
        {
            using var client = factory.CreateClientAs(who);
            using var response = await client.GetAsync("/api/baleday/session");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore); // توکن به کاربر بسته است و نباید از کش بیاید
        }
    }

    /// <summary>صفحه ایستاست و از اکشن نمی‌گذرد؛ این نشانی‌های کوتاه بی ورود هم باید به آن برسند.</summary>
    [PostgresTheory]
    [InlineData("/baleday")]
    [InlineData("/baleday/")]
    [InlineData("/BaleDay")]
    public async Task ShortAddress_RedirectsToThePage_WithoutSigningIn(string url)
    {
        using var anonymous = factory.CreateRawClient();
        using var response = await anonymous.GetAsync(url);
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/baleday/index.html", response.Headers.Location?.OriginalString);
    }

    [PostgresFact]
    public async Task EntryPoints_AreOnHomeMoreShipmentsAndImport()
    {
        const string link = "href=\"/baleday/index.html\"";
        var tenant = await P2Tenant.CreateAsync(factory);
        using var merchant = factory.CreateClientAs(tenant.Merchant);
        foreach (var url in new[] { "/", "/More", "/Shipments", "/Import" })
            Assert.Contains(link, await merchant.GetStringAsync(url));

        // انباردار هم فرش را در عدل می‌گذارد؛ فقط ارسال به سامانه مال او نیست
        using var op = factory.CreateClientAs(tenant.Operator);
        foreach (var url in new[] { "/", "/More", "/Shipments" })
            Assert.Contains(link, await op.GetStringAsync(url));
    }

    // ── کمکی‌ها ────────────────────────────────────────────────────────────

    /// <summary>بارگذاری به همان شکل دفتر: توکن از <c>/api/baleday/session</c>، نه از صفحه‌ای که فرم دارد.</summary>
    private static async Task<JsonElement> UploadAsync(P1Client client, string fixture = "baleday-sample.xlsx")
    {
        var file = new ByteArrayContent(await File.ReadAllBytesAsync(Path.Combine(AppContext.BaseDirectory, "fixtures", fixture)));
        file.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        using var body = new MultipartFormDataContent { { file, "file", "baleday.xlsx" } };
        using var session = await client.GetAsync("/api/baleday/session");
        var token = (await JsonAsync(session)).GetProperty("token").GetString();
        var cookies = string.Join("; ", CookieParser.ReadSetCookies(session).Select(c => $"{c.Key}={c.Value}"));
        using var response = await PostAsync(client, "/api/imports", body, token, cookies);
        return await JsonAsync(response);
    }

    /// <summary>با توکنِ خودِ صفحه، مثل صفحهٔ محموله؛ انباردار به توکن دفتر دسترسی ندارد.</summary>
    private static async Task<HttpResponseMessage> PostPhotoAsync(P1Client client, string url, byte[] jpeg)
    {
        using var body = new MultipartFormDataContent
        {
            { new ByteArrayContent(jpeg), "file", "photo.jpg" },
            { new ByteArrayContent(jpeg[..100]), "thumbnail", "thumb" },
            { new StringContent("1600"), "width" },
            { new StringContent("1200"), "height" }
        };
        var page = await AntiforgeryHelper.FetchAsync(client.Http, "/Account/Profile");
        return await PostAsync(client, url, body, page.FormToken, page.CookieHeader);
    }

    private static async Task<HttpResponseMessage> PostAsync(P1Client client, string url, HttpContent body, string? token, string cookies)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = body };
        request.Headers.Add("X-CSRF-TOKEN", token);
        if (cookies.Length > 0) request.Headers.Add("Cookie", cookies);
        return await client.Http.SendAsync(request);
    }

    private static Task<JsonElement> PreviewAsync(P1Client client, JsonElement job)
        => SendAsync(client, HttpMethod.Post, $"/api/imports/{Id(job)}/preview",
            new { sheet = job.GetProperty("sheets")[0].GetString(), options = SendOptions });

    private static Task<JsonElement> CommitAsync(P1Client client, JsonElement job, JsonElement preview)
        => SendAsync(client, HttpMethod.Post, $"/api/imports/{Id(job)}/commit", new { saveMapping = false, version = Version(preview) });

    private static async Task<List<ShipmentLine>> LinesAsync(DbContext db, Guid shipmentId)
        => await db.Set<ShipmentLine>().IgnoreQueryFilters().AsNoTracking()
            .Include(l => l.Rug).Include(l => l.Bale).Include(l => l.Value)
            .Where(l => l.ShipmentId == shipmentId)
            .OrderBy(l => l.Bale.Number).ThenBy(l => l.Seq).ToListAsync();

    private static bool IsError(JsonElement issue) => issue.GetProperty("severity").GetString() == "error";

    private static void AssertImport(JsonElement sent, int status, JsonElement? shipment)
    {
        Assert.Equal(status, sent.GetProperty("status").GetInt32());
        Assert.Equal(shipment?.GetProperty("shipmentId").GetGuid(), sent.GetProperty("shipmentId").Deserialize<Guid?>());
        Assert.Equal(shipment?.GetProperty("shipmentNumber").GetInt32(), sent.GetProperty("shipmentNumber").Deserialize<int?>());
    }

    /// <summary>فیلد دلخواه فرش (رنگ متن و رنگ حاشیه) از JSON ذخیره‌شده؛ نبود و null یعنی خالی.</summary>
    private static string Custom(Rug rug, string key)
    {
        if (rug.MetadataJson is null) return "";
        using var doc = JsonDocument.Parse(rug.MetadataJson);
        return doc.RootElement.TryGetProperty(key, out var value) ? value.GetString() ?? "" : "";
    }
}
