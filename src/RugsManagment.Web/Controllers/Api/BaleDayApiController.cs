using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RugsManagment.Application.Features.Import;
using RugsManagment.Domain.Enums;
using RugsManagment.Web.Auth;

namespace RugsManagment.Web.Controllers.Api;

/// <summary>توکن ضد CSRF برای ارسال از «دفتر عدل‌بندی».</summary>
public sealed record BaleDaySessionDto(string Token);

/// <summary>سرنوشت یک ورود؛ محموله فقط وقتی ثبت شده و هنوز هست.</summary>
public sealed record BaleDayImportDto(ImportStatus Status, Guid? ShipmentId, int? ShipmentNumber);

/// <summary>
/// دو پرسش کوچک که «دفتر عدل‌بندی» پیش و پس از ارسال دارد؛ خودِ ارسال از همان <c>/api/imports</c> می‌گذرد و این‌جا هیچ
/// نوشتنی نیست. سیاستش همان سیاست ورود از اکسل است، پس ۴۰۱ و ۴۰۳ همان «می‌شود فرستاد یا نه» هستند.
/// </summary>
[Route("api/baleday")]
[Authorize(Policy = Policies.Business)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class BaleDayApiController(IAntiforgery antiforgery, IImportJobRepository imports) : ApiControllerBase
{
    /// <summary>
    /// صفحهٔ دفتر ایستا و بی‌کاربر است و <c>meta[name=csrf-token]</c> ندارد، پس توکن را از این‌جا می‌گیرد. خواندنش از سایت
    /// دیگر ممکن نیست: CORS روشن نیست و توکن بی کوکی همتایش (که همین پاسخ می‌گذارد) به کاری نمی‌آید.
    /// </summary>
    [HttpGet("session")]
    public IActionResult Session()
        => Ok(new BaleDaySessionDto(antiforgery.GetAndStoreTokens(HttpContext).RequestToken!));

    /// <summary>
    /// «ثبتی که جوابش نرسید، نشست یا نه؟» — با شمارهٔ محموله، تا ارسالِ دوباره محمولهٔ دوم نسازد. <c>GET /api/imports/{id}</c>
    /// شمارهٔ محموله را ندارد و هر بار فایل را هم از نو می‌خواند.
    /// </summary>
    [HttpGet("imports/{id:guid}")]
    public async Task<IActionResult> Import(Guid id, CancellationToken ct)
    {
        var tenantId = User.RequireTenantId();
        var job = await imports.FindAsync(tenantId, id, ct);
        if (job is null) return NotFound(new { message = "این ورود پیدا نشد." });
        var shipment = job.ShipmentId is { } shipmentId ? await imports.ShipmentAsync(tenantId, shipmentId, ct) : null;
        return Ok(new BaleDayImportDto(job.Status, shipment?.Id, shipment?.Number));
    }
}
