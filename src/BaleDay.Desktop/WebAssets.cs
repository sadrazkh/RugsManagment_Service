using System.Reflection;

namespace BaleDay.Desktop;

/// <summary>
/// صفحه‌های ساخته‌شدهٔ Vue که داخل exe جاسازی شده‌اند. از حافظه به WebView داده می‌شوند و روی دیسک باز نمی‌شوند، پس پاک‌سازی
/// Temp یا بسته شدن نیمه‌کاره نمی‌تواند برنامه را نصفه کند.
/// </summary>
internal sealed class WebAssets
{
    /// <summary>
    /// دامنهٔ <c>.invalid</c> طبق RFC 2606 هیچ‌وقت در اینترنت وجود ندارد؛ <c>.local</c> نه، چون ویندوز آن را در شبکه می‌جوید.
    /// https است تا مرورگر آن را «زمینهٔ امن» بداند (crypto.randomUUID). با HOST در storage/desktop.ts یکی است.
    /// </summary>
    public const string Origin = "https://baleday.invalid";
    public const string StartPage = Origin + "/index.html";

    /// <summary>صفحه فقط به فایل‌های خودش دسترسی دارد؛ هیچ راهی به شبکه نیست، حتی اگر روزی چیزی در آن تزریق شود.</summary>
    private const string Policy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
        + "media-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".webmanifest"] = "application/manifest+json; charset=utf-8",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".webp"] = "image/webp",
        [".ico"] = "image/x-icon",
        [".woff2"] = "font/woff2",
        [".woff"] = "font/woff",
        [".mp3"] = "audio/mpeg",
        [".wav"] = "audio/wav",
    };

    private readonly Dictionary<string, string> _resources;
    private readonly Assembly _assembly = typeof(WebAssets).Assembly;

    public WebAssets()
    {
        _resources = _assembly.GetManifestResourceNames()
            .Where(n => n.StartsWith("web/", StringComparison.Ordinal))
            .ToDictionary(n => "/" + n["web/".Length..].Replace('\\', '/'), n => n, StringComparer.Ordinal);
    }

    public bool HasStartPage => _resources.ContainsKey("/index.html");

    public static bool IsOurs(string? url)
        => Uri.TryCreate(url, UriKind.Absolute, out var uri)
           && uri.GetLeftPart(UriPartial.Authority).Equals(Origin, StringComparison.OrdinalIgnoreCase);

    /// <returns><c>null</c> یعنی نشانی مال ما نیست یا چنین فایلی نداریم.</returns>
    public (Stream Content, string Headers)? Find(string url)
    {
        if (!IsOurs(url))
            return null;
        var path = Uri.UnescapeDataString(new Uri(url).AbsolutePath);
        if (path == "/")
            path = "/index.html";
        if (!_resources.TryGetValue(path, out var name))
            return null;

        // WebView این جریان را از نخ دیگری و تا بعد از برگشتن ما می‌خواند
        var copy = new MemoryStream();
        using (var resource = _assembly.GetManifestResourceStream(name)!)
            resource.CopyTo(copy);
        copy.Position = 0;
        var type = ContentTypes.GetValueOrDefault(Path.GetExtension(path), "application/octet-stream");
        // no-store: بعد از گذاشتن نسخهٔ تازهٔ برنامه صفحهٔ کهنه از حافظهٔ WebView نیاید
        return (copy, $"Content-Type: {type}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: {Policy}");
    }
}
