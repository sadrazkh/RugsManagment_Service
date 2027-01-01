namespace RugsManagment.Tests.BaleDay;

/// <summary>
/// «دفتر عدل‌بندی» خروجی ساخت است و در مخزن نیست؛ اگر یکی از این سطرها بیفتد هیچ آزمون دیگری نمی‌فهمد و <c>/baleday</c>
/// فقط در سرور ۴۰۴ می‌شود (یا کش بی‌اینترنتش پاک می‌شود).
/// </summary>
public class BaleDayBuildTests
{
    private const string Output = "src/RugsManagment.Web/wwwroot/baleday/";

    [Fact]
    public void DockerImage_ContainsTheNotebook()
    {
        if (Read("Dockerfile") is not { } dockerfile) return;
        var lines = dockerfile.Split('\n', StringSplitOptions.TrimEntries);
        // فونت و نمادهای دفتر بیرون از ClientApp‌اند، پس کل پروژهٔ وب باید پیش از build برسد
        var copy = Array.IndexOf(lines, "COPY src/RugsManagment.Web/ /build/");
        Assert.True(copy >= 0 && copy < Array.IndexOf(lines, "RUN npm run build"));
        Assert.Contains("COPY --from=frontend /build/wwwroot/baleday /publish/wwwroot/baleday", lines);
    }

    [Theory]
    [InlineData(".gitignore")]
    [InlineData(".dockerignore")]
    public void GeneratedFolder_IsIgnored(string file)
    {
        if (Read(file) is not { } text) return;
        Assert.Contains(Output, text.Split('\n', StringSplitOptions.TrimEntries));
    }

    [Fact]
    public void NpmBuild_BuildsTheNotebookToo()
    {
        if (Read("src/RugsManagment.Web/ClientApp/package.json") is not { } text) return;
        using var package = System.Text.Json.JsonDocument.Parse(text);
        Assert.Contains("vite.baleday.config.ts", package.RootElement.GetProperty("scripts").GetProperty("build").GetString()
            + package.RootElement.GetProperty("scripts").GetProperty("build:baleday").GetString());
        Assert.Contains("baleday", package.RootElement.GetProperty("scripts").GetProperty("build").GetString());
    }

    private static string? Read(string file)
        => Fixtures.RepositoryRoot() is { } root ? File.ReadAllText(Path.Combine(root.FullName, file)) : null;
}
