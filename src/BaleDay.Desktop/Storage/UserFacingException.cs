namespace BaleDay.Desktop.Storage;

/// <summary>خطایی که متنش فارسی است و همان‌طور به کاربر نشان داده می‌شود.</summary>
internal sealed class UserFacingException(string message, Exception? inner = null) : Exception(message, inner)
{
    private const int DiskFull = unchecked((int)0x80070070);
    private const int HandleDiskFull = unchecked((int)0x80070027);

    /// <summary>ترجمهٔ هر خطا به جمله‌ای که کاربر بداند چه کند؛ جزئیات فنی فقط در گزارش می‌ماند.</summary>
    public static string MessageFor(Exception error) => error switch
    {
        UserFacingException => error.Message,
        IOException { HResult: DiskFull or HandleDiskFull } => "جای خالی دیسک تمام شده است. چند فایل اضافه را پاک کنید؛ برنامه خودش دوباره ذخیره می‌کند.",
        UnauthorizedAccessException => "ویندوز اجازهٔ نوشتن فایل را نداد.",
        IOException => "فایل روی دیسک خوانده یا نوشته نشد.",
        _ => "خطای پیش‌بینی‌نشده در برنامه. جزئیات در فایل گزارش نوشته شد.",
    };
}
