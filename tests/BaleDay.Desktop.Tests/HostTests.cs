namespace BaleDay.Desktop.Tests;

public sealed class HostTests : TempFolder
{
    [Theory]
    [InlineData("https://baleday.invalid/index.html", true)]
    [InlineData("https://baleday.invalid", true)]
    [InlineData("http://baleday.invalid/", false)]
    [InlineData("https://baleday.invalid.evil.com/", false)]
    [InlineData("https://baleday.invalid:8443/", false)]
    [InlineData("https://baleday.invalid@evil.com/", false)]
    [InlineData("file:///C:/index.html", false)]
    [InlineData("about:blank", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void OnlyOurOrigin_IsTrusted(string? url, bool expected) => Assert.Equal(expected, WebAssets.IsOurs(url));

    [Fact]
    public void RedirectedPaths_NeverTouchTheRealProfile()
    {
        var paths = AppPaths.Resolve(At("data"));
        Assert.All(new[] { paths.Root, paths.Mirror, paths.Desktop, paths.Documents, paths.Temp, paths.WebView, paths.Exports, paths.Logs, paths.TestDrives },
            p => Assert.StartsWith(At("data"), p));
    }

    [Fact]
    public void SecondInstance_IsTurnedAway_AndTheFirstIsNotified()
    {
        using var activated = new ManualResetEventSlim();
        using (var first = SingleInstance.Acquire(Root, TimeSpan.Zero))
        {
            first!.OnActivated(activated.Set);
            Assert.Null(SingleInstance.Acquire(Root, TimeSpan.Zero));
            Assert.True(activated.Wait(5000));
        }

        using var next = SingleInstance.Acquire(Root, TimeSpan.Zero);
        Assert.NotNull(next);
    }
}
