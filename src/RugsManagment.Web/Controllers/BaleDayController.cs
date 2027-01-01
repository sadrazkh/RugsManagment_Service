using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace RugsManagment.Web.Controllers;

/// <summary>
/// درِ ورودی «دفتر عدل‌بندی»: <c>/baleday</c> (با هر بزرگی حروف، با یا بی «/») به صفحهٔ ایستای <see cref="Page"/> می‌رود.
///
/// خودِ صفحه را UseStaticFiles از <c>wwwroot/baleday</c> (خروجی <c>npm run build:baleday</c>) می‌دهد و عمداً ورود نمی‌خواهد:
/// هیچ داده‌ای از سرور ندارد، فرش‌ها در همان دستگاه‌اند و باید وسط انبارِ بی‌اینترنت هم باز شود. ورود فقط برای «ارسال به
/// سامانه» لازم است (<see cref="Api.BaleDayApiController"/>).
/// </summary>
[AllowAnonymous]
public sealed class BaleDayController : Controller
{
    /// <summary>نشانی صفحه؛ منو، خانه، محموله‌ها و «ورود از اکسل» همه همین را پیوند می‌دهند.</summary>
    public const string Page = "/baleday/index.html";

    [HttpGet("/baleday")]
    public IActionResult Index() => Redirect("~" + Page);
}
