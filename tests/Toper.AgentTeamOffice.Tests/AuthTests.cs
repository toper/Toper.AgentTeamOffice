using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Tests;

public class AuthTests
{
    private static TestApp NewApp() => new(new Dictionary<string, string?>
    {
        ["ATO_ADMIN_LOGIN"] = "admin",
        ["ATO_ADMIN_PASSWORD"] = "Haslo1234!",
    });

    private static Task<HttpResponseMessage> Login(HttpClient c, string login, string password) =>
        c.PostAsJsonAsync("/api/auth/login", new { login, password });

    [Fact]
    public async Task Seeder_creates_admin_when_db_empty()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();

        var login = await Login(client, "admin", "Haslo1234!");
        Assert.Equal(HttpStatusCode.NoContent, login.StatusCode);

        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.True(me.GetProperty("isAdmin").GetBoolean());
        Assert.Equal("admin", me.GetProperty("login").GetString());
    }

    [Fact]
    public async Task Login_wrong_password_returns_401()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();

        var response = await Login(client, "admin", "zle");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Me_without_cookie_returns_401_not_redirect()
    {
        using var app = NewApp();
        var client = app.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

        var response = await client.GetAsync("/api/auth/me");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Login_is_rate_limited_after_10_attempts()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();

        for (var i = 0; i < 10; i++)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, "admin", "zle")).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(client, "admin", "zle")).StatusCode);
        // A different login name has its own partition.
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, "ktos", "zle")).StatusCode);
    }

    [Fact]
    public async Task Deactivated_user_cookie_is_rejected()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();
        Assert.Equal(HttpStatusCode.NoContent, (await Login(client, "admin", "Haslo1234!")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);

        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Users.Single().IsActive = false;
            await db.SaveChangesAsync();
        }

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    private static string OversizedLoginJson() =>
        JsonSerializer.Serialize(new { login = "admin", password = new string('x', 5000) });

    [Fact]
    public async Task Login_body_over_4096_bytes_returns_413()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();

        var response = await client.PostAsync("/api/auth/login",
            new StringContent(OversizedLoginJson(), System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }

    [Fact]
    public async Task Chunked_login_body_over_4096_bytes_returns_413()
    {
        using var app = NewApp();
        var client = app.CreateHttpsClient();
        var content = new StreamContent(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(OversizedLoginJson())));
        content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = content };
        request.Headers.TransferEncodingChunked = true;

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }

    [Fact]
    public async Task Plugin_account_cannot_log_in_with_password()
    {
        using var app = NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        string login;
        using (var scope = app.Services.CreateScope())
            login = scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.Single(u => u.Id == id).Login;
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, login, "")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, login, "Haslo1234!")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Hub_negotiate_without_cookie_returns_401_not_redirect()
    {
        using var app = NewApp();
        var client = app.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

        var response = await client.PostAsync("/hubs/office/negotiate?negotiateVersion=1", null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
