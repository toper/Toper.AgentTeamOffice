using System.Net;

namespace Toper.AgentTeamOffice.Tests;

/// <remarks>
/// Production environment: in Development the host also serves the project's own wwwroot through the
/// static web assets manifest, which would mask the temporary web root used here.
/// </remarks>
public sealed class SpaHostingTests : IDisposable
{
    private const string IndexMarker = "<!doctype html><title>spa-index-marker</title>";
    private readonly string _webRoot = Path.Combine(Path.GetTempPath(), "ato-webroot-" + Guid.NewGuid().ToString("N"));

    private TestApp AppWithIndex()
    {
        Directory.CreateDirectory(Path.Combine(_webRoot, "assets"));
        File.WriteAllText(Path.Combine(_webRoot, "index.html"), IndexMarker);
        File.WriteAllText(Path.Combine(_webRoot, "assets", "app.js"), "console.log(1)");
        return new TestApp(environment: "Production", webRoot: _webRoot);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/login")]
    [InlineData("/admin")]
    [InlineData("/profile/keys")]
    public async Task Spa_routes_serve_index_html_when_present(string path)
    {
        using var app = AppWithIndex();
        var response = await app.CreateHttpsClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(IndexMarker, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Static_assets_are_served()
    {
        using var app = AppWithIndex();
        var response = await app.CreateHttpsClient().GetAsync("/assets/app.js");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("console.log(1)", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Glb_models_are_served_as_gltf_binary()
    {
        using var app = AppWithIndex();
        Directory.CreateDirectory(Path.Combine(_webRoot, "models"));
        File.WriteAllBytes(Path.Combine(_webRoot, "models", "desk.glb"), [0x67, 0x6c, 0x54, 0x46]);
        var response = await app.CreateHttpsClient().GetAsync("/models/desk.glb");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("model/gltf-binary", response.Content.Headers.ContentType?.MediaType);
    }

    [Theory]
    [InlineData("/api/nope")]
    [InlineData("/api")]
    [InlineData("/hubs/nope")]
    [InlineData("/assets/missing.js")]
    public async Task Api_hub_and_file_paths_do_not_fall_back_to_index(string path)
    {
        using var app = AppWithIndex();
        var response = await app.CreateHttpsClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotEqual("text/html", response.Content.Headers.ContentType?.MediaType);
    }

    // /hooks/{file} needs login: anonymous requests get 401 (like /api), never a redirect to the SPA.
    [Theory]
    [InlineData("/hooks/nope")]
    [InlineData("/hooks/ato-hook.ps1")]
    public async Task Anonymous_hook_paths_get_401_not_index(string path)
    {
        using var app = AppWithIndex();
        var response = await app.CreateHttpsClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.NotEqual("text/html", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Missing_web_root_starts_and_returns_404()
    {
        using var app = new TestApp(environment: "Production", webRoot: _webRoot); // no index.html
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/healthz")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/admin")).StatusCode);
    }

    public void Dispose()
    {
        try { Directory.Delete(_webRoot, recursive: true); } catch (DirectoryNotFoundException) { }
    }
}
