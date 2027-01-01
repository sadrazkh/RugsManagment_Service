using RugsManagment.Application.Common;
using RugsManagment.Web.Navigation;

namespace RugsManagment.Web.Home.Cards;

/// <summary>مدل نوار «نگله‌بندی سریع» خانه.</summary>
/// <param name="Terms">واژه‌های نگله/عدل کارگاه</param>
public sealed record HomeBaleDayModel(BaleTermWords Terms);

/// <summary>
/// نوار تمام‌عرض «عدل‌بندی سریع» زیر کاشی‌های خانه: درِ «دفتر عدل‌بندی» برای روزی که فرش‌ها پشت هم بسته می‌شوند.
/// کاشی پنجم نیست تا ردیف چهارتایی کاشی‌ها (A.4) نشکند. پولی ندارد، پس برای همهٔ نقش‌های کارگاه یکی است.
/// </summary>
public sealed class BaleDayCard(IHttpContextAccessor httpContextAccessor) : IHomeCard
{
    public string Key => "baleday";

    public int Order => HomeCardOrder.Tiles + 50;

    public async Task<HomeCardView?> BuildAsync(HomeCardContext context, CancellationToken cancellationToken)
    {
        var http = httpContextAccessor.HttpContext;
        var terms = http is null ? BaleTerms.Negleh : await AppShell.TermsAsync(http);
        return new HomeCardView("~/Views/Shared/Components/HomeCards/BaleDay.cshtml", new HomeBaleDayModel(terms), Wide: true);
    }
}
