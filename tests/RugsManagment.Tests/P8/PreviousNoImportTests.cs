using RugsManagment.Application.DTOs.Import;
using RugsManagment.Application.Features.Import;
using RugsManagment.Domain.Enums;
namespace RugsManagment.Tests.P8;

/// <summary>ستون «شمارهٔ قبلی» در ورود از اکسل: با ستون خوانده و یکسان می‌شود، بی ستون هیچ چیز عوض نمی‌شود.</summary>
public sealed class PreviousNoImportTests
{
    private static SheetGrid Sheet(string[] header, params string[][] data)
        => new("test", data.Length + 1, header.Length, new[] { header }.Concat(data)
            .SelectMany((row, r) => row.Select((v, c) => new SheetCell(r + 1, c + 1, v))).ToArray(), []);

    private static readonly string[] Plain = ["شماره", "طول", "عرض", "تعداد", "نقشه"];

    private static ImportPreviewDto Plan(SheetGrid sheet, IReadOnlyDictionary<int, Dictionary<string, string?>>? overrides = null)
        => ImportPlanner.Plan(sheet, 1, HeaderDictionary.Map(sheet, 1), new(ImportMode.StockOnly), overrides);

    [Theory]
    [InlineData("شماره قبلی")]
    [InlineData("شمارهٔ قبلی")]
    [InlineData("شمارۀ قبلی")]
    [InlineData(" شماره  قبلي ")]
    [InlineData("شماره قدیم")]
    [InlineData("شماره قدیمی")]
    [InlineData("شماره پرونده")]
    public void HeaderVariants_AreRecognised_BesideTheMainNumber(string header)
    {
        var map = HeaderDictionary.Map(Sheet([.. Plain, header]), 1);
        Assert.Equal(6, map["previousNo"]);
        Assert.Equal(1, map["serial"]);
    }

    [Fact]
    public void PreviousNo_DoesNotCountTowardsDetectingTheHeader()
    {
        Assert.Null(HeaderDictionary.Detect(Sheet(["شماره", "طول", "عرض", "تعداد", "شماره پرونده"], ["1", "2", "1", "1", "9"])));
        Assert.Equal(1, HeaderDictionary.Detect(Sheet([.. Plain, "شماره پرونده"], ["1", "2", "1", "1", "ساده", "9"])));
    }

    [Theory]
    [InlineData("۱۲/الف  ٤٥ ", "12/الف 45")]
    [InlineData("0012", "0012")]
    [InlineData("   ", null)]
    public void Value_IsNormalisedLikeTheNotebook(string typed, string? stored)
    {
        var row = Assert.Single(Plan(Sheet([.. Plain, "شماره قبلی"], ["1", "2", "1", "1", "ساده", typed])).Rows);
        Assert.Equal("create", row.Action);
        Assert.Equal(stored, row.Values["previousNo"]);
        Assert.DoesNotContain(row.Issues, i => i.Field == "previousNo");
    }

    [Fact]
    public void DuplicatesAreFine_AndTooLongIsCutWithAWarning()
    {
        var rows = Plan(Sheet([.. Plain, "شماره قبلی"],
            ["1", "2", "1", "1", "ساده", "500"], ["2", "2", "1", "1", "ساده", "500"], ["3", "2", "1", "1", "ساده", new string('7', 61)])).Rows;
        Assert.All(rows, r => Assert.Equal("create", r.Action));
        Assert.Equal(["500", "500", new string('7', 60)], rows.Select(r => r.Values["previousNo"]));
        Assert.Equal("warning", Assert.Single(rows[2].Issues, i => i.Code == "W_PREVIOUS_NO_TOO_LONG").Severity);
    }

    [Fact]
    public void WithoutTheColumn_RowsHaveNoKeyAndNoNewIssue()
    {
        var row = Assert.Single(Plan(Sheet(Plain, ["1", "2", "1", "1", "ساده"])).Rows);
        Assert.False(row.Values.ContainsKey("previousNo"));
        Assert.DoesNotContain(row.Issues, i => i.Code.Contains("PREVIOUS", StringComparison.Ordinal));
    }

    [Fact]
    public void TypedInTheReview_WorksEvenWithoutTheColumn()
    {
        var overrides = new Dictionary<int, Dictionary<string, string?>> { [2] = new() { ["previousNo"] = "۹۰۱" } };
        Assert.Equal("901", Assert.Single(Plan(Sheet(Plain, ["1", "2", "1", "1", "ساده"]), overrides).Rows).Values["previousNo"]);
    }
}
