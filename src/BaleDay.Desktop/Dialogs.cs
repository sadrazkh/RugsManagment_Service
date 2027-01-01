namespace BaleDay.Desktop;

/// <summary>پیام‌های فارسی ویندوز، راست‌به‌چپ.</summary>
internal static class Dialogs
{
    public const string Title = "دفتر عدل‌بندی";

    private const MessageBoxOptions Rtl = MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign;

    public static void Error(string text)
        => MessageBox.Show(text, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button1, Rtl);

    /// <summary>پیش‌فرض «خیر» است تا Enter یا ضربهٔ اشتباه کار خطرناک‌تر را نکند.</summary>
    public static bool Ask(IWin32Window owner, string text)
        => MessageBox.Show(owner, text, Title, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2, Rtl) == DialogResult.Yes;
}
