using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Tests;

public class LoginLinkTests
{
    private const string RedeemUrl = "/api/auth/login-link";

    private static TestApp NewApp(string? publicUrl = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
        };
        if (publicUrl is not null) settings["ATO_PUBLIC_URL"] = publicUrl;
        var app = new TestApp(settings);
        _ = app.Server;
        return app;
    }

    private static async Task<(int UserId, string Key)> PluginUserWithKeyAsync(TestApp app)
    {
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);
        return (id, key);
    }

    private static Task<HttpResponseMessage> RedeemAsync(HttpClient client, string? token) =>
        client.PostAsJsonAsync(RedeemUrl, new { token });

    [Fact]
    public async Task Login_link_url_carries_token_only_in_fragment()
    {
        var publicBase = "https://office-" + Guid.NewGuid().ToString("N")[..8] + ".test";
        using var app = NewApp(publicUrl: publicBase + "/");
        var (_, key) = await PluginUserWithKeyAsync(app);

        var response = await TestUsers.BearerClient(app, key).PostAsync("/api/v1/login-link", null);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var url = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("url").GetString()!;
        Assert.StartsWith(publicBase + "/login/link#", url);
        Assert.DoesNotContain("?", url);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", url[(url.IndexOf('#') + 1)..]);

        // Without ATO_PUBLIC_URL the base comes from the request.
        using var local = NewApp();
        var (_, localKey) = await PluginUserWithKeyAsync(local);
        var localUrl = (await (await TestUsers.BearerClient(local, localKey).PostAsync("/api/v1/login-link", null))
            .Content.ReadFromJsonAsync<JsonElement>()).GetProperty("url").GetString()!;
        Assert.StartsWith("https://localhost/login/link#", localUrl);
    }

    [Fact]
    public async Task Login_link_signs_in_plugin_account()
    {
        using var app = NewApp();
        var (id, key) = await PluginUserWithKeyAsync(app);
        var token = await TestUsers.LoginLinkTokenAsync(app, key);
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.NoContent, (await RedeemAsync(client, token)).StatusCode);

        var me = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var body = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(id, body.GetProperty("id").GetInt32());
        Assert.True(body.GetProperty("isPluginAccount").GetBoolean());
        Assert.False(body.GetProperty("isAdmin").GetBoolean());
    }

    [Fact]
    public async Task Login_link_is_single_use()
    {
        using var app = NewApp();
        var (_, key) = await PluginUserWithKeyAsync(app);
        var token = await TestUsers.LoginLinkTokenAsync(app, key);

        Assert.Equal(HttpStatusCode.NoContent, (await RedeemAsync(app.CreateHttpsClient(), token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(app.CreateHttpsClient(), token)).StatusCode);
    }

    [Fact]
    public async Task Login_link_expires_after_2_minutes()
    {
        using var app = NewApp();
        var (_, key) = await PluginUserWithKeyAsync(app);
        var token = await TestUsers.LoginLinkTokenAsync(app, key);

        app.Time.Advance(TimeSpan.FromMinutes(2) + TimeSpan.FromSeconds(1));

        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(app.CreateHttpsClient(), token)).StatusCode);
    }

    [Fact]
    public async Task Login_link_denied_for_password_account()
    {
        using var app = NewApp();
        var id = await TestUsers.AddUserAsync(app, "ala", "Haslo12345!");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);

        var response = await TestUsers.BearerClient(app, key).PostAsync("/api/v1/login-link", null);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await app.CreateHttpsClient().PostAsync("/api/v1/login-link", null)).StatusCode);
    }

    [Fact]
    public async Task Login_link_for_blocked_account_fails()
    {
        using var app = NewApp();
        var (id, key) = await PluginUserWithKeyAsync(app);
        var token = await TestUsers.LoginLinkTokenAsync(app, key);
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.Users.FindAsync(id))!.IsActive = false;
            await db.SaveChangesAsync();
        }

        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(app.CreateHttpsClient(), token)).StatusCode);
    }

    [Fact]
    public async Task Login_link_garbage_token_returns_401()
    {
        using var app = NewApp();
        var (_, key) = await PluginUserWithKeyAsync(app);
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(client, "nie-ma-takiego-tokenu-0123456789")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(client, "")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await RedeemAsync(client, null)).StatusCode);

        // A valid token in the query string is not accepted.
        var token = await TestUsers.LoginLinkTokenAsync(app, key);
        var inQuery = await client.PostAsJsonAsync($"{RedeemUrl}?token={token}", new { });
        Assert.Equal(HttpStatusCode.Unauthorized, inQuery.StatusCode);
    }

    [Fact]
    public async Task Login_link_redeem_body_over_4096_bytes_returns_413()
    {
        using var app = NewApp();
        var json = JsonSerializer.Serialize(new { token = new string('x', 5000) });

        var response = await app.CreateHttpsClient().PostAsync(RedeemUrl, new StringContent(json, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }
}
