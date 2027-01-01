using RugsManagment.Web.Controllers;

namespace RugsManagment.Web.Navigation;

/// <summary>
/// «دفتر عدل‌بندی» در «بیشتر» و Ctrl+K، نه در نوارها: کار یک روزِ مشخص است و نوار پایین گوشی جای پنج کار هرروزه است.
/// «عدل‌بندی» این‌جا نام خودِ برنامه است (روی نمادش در گوشی و سرفیس هم همین است)، نه واژهٔ نگله/عدلِ کارگاه که منو نمی‌داند.
/// </summary>
public sealed class BaleDayNavContributor : INavContributor
{
    public const string Key = "baleday";

    public IEnumerable<NavItem> GetItems(NavContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!context.CanFloor)
            yield break;

        yield return new NavItem(Key, "دفتر عدل‌بندی", BaleDayController.Page, "bale", NavOrder.Shipments + 5,
            NavSlot.More | NavSlot.Command, Hint: "ثبت تند فرش‌ها در روز بسته‌بندی؛ بی‌اینترنت هم کار می‌کند");
    }
}
