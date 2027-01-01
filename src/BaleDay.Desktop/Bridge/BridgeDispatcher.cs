using System.Text.Encodings.Web;
using System.Text.Json;
using BaleDay.Desktop.Storage;

namespace BaleDay.Desktop.Bridge;

/// <summary>
/// سمت ویندوزیِ پل: پیام <c>{ id, op, args }</c> می‌گیرد و <c>{ id, ok, result | error }</c> برمی‌گرداند. فقط همین چند کار
/// را می‌شناسد و هر پیام بدشکل یا پاسخ خطا می‌گیرد یا (بی شناسه) نادیده گرفته می‌شود؛ هیچ پیامی برنامه را نمی‌اندازد.
///
/// کار در همان لحظهٔ رسیدن پیام، پیش از هر await، در صف می‌نشیند؛ پس ترتیب نوشتن همان ترتیب فرستادن است.
/// </summary>
internal sealed class BridgeDispatcher(DocumentStore store, PhotoStore photos, ExportWriter exports, Action<string, Exception?> log)
{
    /// <summary>خروجی ۵۰ مگابایتی با base64 حدود ۶۷ میلیون نویسه است.</summary>
    public const int MaxMessageLength = 70_000_000;
    private const int MaxIdLength = 100;
    private const int MaxPhotoFiles = 20_000;

    private static readonly JsonSerializerOptions Json = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private readonly SerialQueue _documents = new();
    /// <summary>جدا از دفترها: دسکتاپِ روی OneDrive اگر کند باشد نباید ذخیرهٔ دفتر را معطل کند.</summary>
    private readonly SerialQueue _exports = new();
    /// <summary>عکس‌ها هم جدا؛ عکس سنگین یا دیسک کند فقط خود عکس را معطل می‌کند.</summary>
    private readonly SerialQueue _photos = new();
    private volatile bool _lastSaveFailed;

    public int Pending => _documents.Pending + _exports.Pending + _photos.Pending;

    /// <summary>آخرین ذخیره ننشسته و هنوز ذخیرهٔ موفقی بعدش نیامده؛ پیش از بستن باید به کاربر گفته شود.</summary>
    public bool LastSaveFailed => _lastSaveFailed;

    public Task Initialize() => _documents.Enqueue(() =>
    {
        store.Initialize();
        return true;
    });

    /// <returns>متن JSON پاسخ، یا <c>null</c> وقتی پیام شناسه‌ای ندارد که به آن پاسخ دهیم.</returns>
    public async Task<string?> HandleAsync(string message)
    {
        string? id = null;
        try
        {
            if (message.Length > MaxMessageLength)
                throw new UserFacingException("پیام بیش از اندازه بزرگ است.");
            Task<object?> work;
            using (var json = JsonDocument.Parse(message))
            {
                var root = json.RootElement;
                id = Text(root, "id") is { Length: > 0 and <= MaxIdLength } value ? value : null;
                if (id is null)
                {
                    log("پیام بی شناسه نادیده گرفته شد", null);
                    return null;
                }

                work = Start(root);
            }

            return JsonSerializer.Serialize(new { id, ok = true, result = await work }, Json);
        }
        catch (Exception e)
        {
            log($"پیام پل انجام نشد ({id ?? "بی شناسه"})", e);
            return id is null ? null : JsonSerializer.Serialize(new { id, ok = false, error = UserFacingException.MessageFor(e) }, Json);
        }
    }

    private Task<object?> Start(JsonElement root)
    {
        var args = root.TryGetProperty("args", out var a) && a.ValueKind == JsonValueKind.Object ? a : default;
        switch (Text(root, "op"))
        {
            case "list":
                return _documents.Enqueue<object?>(() =>
                {
                    var (texts, unreadable) = store.List();
                    return new { texts, unreadable };
                });
            case "load":
            {
                var docId = Required(args, "docId");
                return _documents.Enqueue<object?>(() => store.Load(docId));
            }
            case "save":
            {
                var docId = Required(args, "docId");
                var text = Required(args, "text");
                return _documents.Enqueue<object?>(() =>
                {
                    _lastSaveFailed = true;
                    store.Save(docId, text);
                    _lastSaveFailed = false;
                    return null;
                });
            }
            case "remove":
            {
                var docId = Required(args, "docId");
                return _documents.Enqueue<object?>(() =>
                {
                    store.Remove(docId);
                    _ = _photos.Enqueue(() => RemovePhotos(docId));
                    return null;
                });
            }
            case "export":
            {
                var name = Required(args, "fileName");
                var bytes = Bytes(args);
                return _exports.Enqueue<object?>(() => exports.Write(name, bytes));
            }
            case "photoSave":
            {
                var (docId, photoId, jpeg) = (Required(args, "docId"), Required(args, "photoId"), Bytes(args));
                return _photos.Enqueue<object?>(() =>
                {
                    photos.Save(docId, photoId, jpeg);
                    return null;
                });
            }
            case "photoLoad":
            {
                var (docId, photoId) = (Required(args, "docId"), Required(args, "photoId"));
                return _photos.Enqueue<object?>(() => photos.Load(docId, photoId) is { } jpeg ? Convert.ToBase64String(jpeg) : null);
            }
            case "photoExport":
            {
                var (docId, name, files) = (Required(args, "docId"), Required(args, "name"), PhotoFiles(args));
                return _photos.Enqueue<object?>(() =>
                {
                    var (path, missing) = exports.WriteFolder(name, files, photoId => ReadForExport(docId, photoId));
                    return new { path, missing };
                });
            }
            default:
                throw new UserFacingException("این کار برای برنامهٔ ویندوز شناخته نیست.");
        }
    }

    /// <summary>دفتر پیش از این حذف شده؛ جا ماندن عکس‌هایش فقط چند فایل بی‌صاحب است، نه خطای کاربر.</summary>
    private bool RemovePhotos(string docId)
    {
        try
        {
            photos.Remove(docId);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            log($"عکس‌های دفتر حذف‌شدهٔ {docId} جابه‌جا نشد", e);
        }

        return true;
    }

    /// <summary>یک عکس ناخوانا «نیست» حساب می‌شود و بقیهٔ عکس‌ها بیرون می‌آیند.</summary>
    private byte[]? ReadForExport(string docId, string photoId)
    {
        try
        {
            return photos.Load(docId, photoId);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or UserFacingException)
        {
            log($"عکس {photoId} برای خروجی خوانده نشد", e);
            return null;
        }
    }

    private static List<(string FileName, string Key)> PhotoFiles(JsonElement args)
    {
        if (!args.TryGetProperty("files", out var files) || files.ValueKind != JsonValueKind.Array || files.GetArrayLength() > MaxPhotoFiles)
            throw new UserFacingException("درخواست صفحه ناقص رسید.");
        return [.. files.EnumerateArray().Select(f => (Required(f, "fileName"), Required(f, "photoId")))];
    }

    private static byte[] Bytes(JsonElement args)
        => args.ValueKind == JsonValueKind.Object && args.TryGetProperty("base64", out var data)
           && data.ValueKind == JsonValueKind.String && data.TryGetBytesFromBase64(out var bytes)
            ? bytes
            : throw new UserFacingException("فایل ناقص رسید.");

    private static string Required(JsonElement args, string name)
        => Text(args, name) ?? throw new UserFacingException("درخواست صفحه ناقص رسید.");

    private static string? Text(JsonElement owner, string name)
        => owner.ValueKind == JsonValueKind.Object && owner.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString()
            : null;
}
