using System.ComponentModel;
using System.Runtime.InteropServices;

namespace BaleDay.Desktop.Storage;

/// <summary>
/// نوشتن بی‌خطر فایل: اول کنار آن در فایل موقت، بعد بیرون راندن از حافظهٔ نهان تا خود دیسک، بعد جابه‌جایی یک‌باره.
/// برق یا برنامه هر لحظه قطع شود، فایل یا کاملاً همان قبلی است یا کاملاً تازه، و هرگز نصفه نیست.
/// </summary>
internal static class AtomicFile
{
    public const string TempSuffix = ".tmp";

    private const int ReplaceExisting = 0x1;
    private const int CopyAllowed = 0x2;
    private const int WriteThrough = 0x8;

    /// <param name="writeTemp">فقط آزمون عوضش می‌کند تا پر شدن دیسک وسط نوشتن را بسازد.</param>
    public static void Write(string path, byte[] bytes, Action<string, byte[]>? writeTemp = null)
    {
        var temp = $"{path}.{Guid.NewGuid():N}{TempSuffix}";
        try
        {
            (writeTemp ?? WriteDurably)(temp, bytes);
            Retry(() => Move(temp, path, ReplaceExisting | WriteThrough));
        }
        catch
        {
            TryDelete(temp);
            throw;
        }

        FlushRename(path);
    }

    /// <summary>فایل تازه را کامل می‌نویسد و تا خود دیسک می‌رساند؛ اگر باشد خطا می‌دهد.</summary>
    public static void WriteDurably(string path, byte[] bytes)
    {
        using var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        stream.Write(bytes);
        stream.Flush(flushToDisk: true);
    }

    /// <summary>جابه‌جایی بی رونویسی؛ اگر مقصد باشد <c>false</c>. «هست یا نه» و «بنویس» یک کار است، پس میانشان چیزی گم نمی‌شود.</summary>
    public static bool TryMoveNew(string source, string target)
    {
        try
        {
            Move(source, target, CopyAllowed | WriteThrough);
            return true;
        }
        catch (IOException) when (File.Exists(target) || Directory.Exists(target))
        {
            return false;
        }
    }

    /// <summary>خواندن بی قفل کردن دیگران؛ نبودن فایل <c>null</c> است ولی خوانده نشدنش خطاست (با «خراب» فرق دارد).</summary>
    /// <param name="patience">چقدر منتظر باز شدن قفل بماند؛ بی آن حدود چهار دهم ثانیه.</param>
    public static byte[]? Read(string path, TimeSpan? patience = null)
    {
        byte[]? bytes = null;
        Retry(() =>
        {
            try
            {
                using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                bytes = new byte[stream.Length];
                stream.ReadExactly(bytes);
            }
            catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
            {
                bytes = null;
            }
        }, patience);
        return bytes;
    }

    /// <summary>
    /// ضدویروس و نمایه‌ساز ویندوز چند صدم ثانیه فایل تازه را نگه می‌دارند؛ آن خطا گذراست و نباید به کاربر برسد.
    /// </summary>
    public static void Retry(Action action, TimeSpan? patience = null)
    {
        var deadline = Environment.TickCount64 + (long)(patience ?? TimeSpan.FromMilliseconds(400)).TotalMilliseconds;
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                action();
                return;
            }
            catch (Exception e) when (Environment.TickCount64 < deadline && IsTransient(e))
            {
                Thread.Sleep(Math.Min(15 * attempt, 100));
            }
        }
    }

    public static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // فایل موقت جامانده در شروع بعدی پاک می‌شود
        }
    }

    private static bool IsTransient(Exception error) => error switch
    {
        UnauthorizedAccessException => true,
        // 32 قفل اشتراک، 33 قفل بخشی از فایل
        IOException => (error.HResult & 0xFFFF) is 32 or 33,
        _ => false,
    };

    private static void Move(string source, string target, int flags)
    {
        if (MoveFileEx(LongPath(source), LongPath(target), flags))
            return;

        var code = Marshal.GetLastWin32Error();
        var message = new Win32Exception(code).Message;
        throw code == 5
            ? new UnauthorizedAccessException(message)
            : new IOException(message, unchecked((int)0x80070000) | code);
    }

    /// <summary>
    /// ویندوز بی این پیشوند مسیر بلندتر از ۲۶۰ نویسه را نمی‌پذیرد. کلاس‌های خود .NET این کار را می‌کنند، پس بی آن فایل موقت
    /// نوشته می‌شد و فقط جابه‌جایی‌اش شکست می‌خورد (Documents در OneDrive با نام‌های بلند).
    /// </summary>
    private static string LongPath(string path)
    {
        var full = Path.GetFullPath(path);
        if (full.StartsWith(@"\\?\", StringComparison.Ordinal))
            return full;
        return full.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + full[2..] : @"\\?\" + full;
    }

    /// <summary>
    /// NTFS خود جابه‌جایی را هم اول در دفترچهٔ خودش نگه می‌دارد؛ flush دوباره روی فایل نهایی آن را هم روی دیسک می‌نشاند.
    /// نشدنش خطای ذخیره نیست: فایل سالم سر جایش است.
    /// </summary>
    private static void FlushRename(string path)
    {
        try
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
            stream.Flush(flushToDisk: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
        }
    }

    [DllImport("kernel32.dll", EntryPoint = "MoveFileExW", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool MoveFileEx(string existingFileName, string newFileName, int flags);
}
