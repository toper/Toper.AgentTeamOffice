using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class EnrollTests
{
    private const string Url = "/api/v1/enroll";
    private const string ReadEvent = """{"protocol":1,"event":"PreToolUse","sessionId":"s1","tool":"Read","folder":"app"}""";

    private static string NewCode() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

    private static TestApp NewApp(string code)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_ENROLL_CODE"] = code,
        };
        var app = new TestApp(settings);
        _ = app.Server;
        return app;
    }

    private static Task<HttpResponseMessage> PostEnrollAsync(HttpClient client, string? code, string? name, string? machine = null) =>
        client.PostAsJsonAsync(Url, new { code, displayName = name, machine });

    private static async Task<JsonElement> CreatedBodyAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<string?> ErrorOfAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString();

    private static T Db<T>(TestApp app, Func<AppDbContext, T> query)
    {
        using var scope = app.Services.CreateScope();
        return query(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private static int ActiveKeyCount(TestApp app, int userId) =>
        Db(app, db => db.ApiKeys.Count(k => k.UserId == userId && k.RevokedAt == null));

    [Fact]
    public async Task Enroll_disabled_without_code_returns_404()
    {
        using var app = TestUsers.NewApp();
        var client = app.CreateHttpsClient();

        var response = await PostEnrollAsync(client, "cokolwiek", "anna");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Enroll_with_wrong_or_empty_code_returns_403_bad_code()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();

        for (var i = 0; i < 10; i++)
        {
            var response = await PostEnrollAsync(client, i % 2 == 0 ? NewCode() : "", "anna");
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal("bad_code", await ErrorOfAsync(response));
        }

        // The 11th request in a minute is refused by the per-IP enroll limiter.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await PostEnrollAsync(client, NewCode(), "anna")).StatusCode);
        Assert.Equal(0, Db(app, db => db.Users.Count(u => u.IsPluginAccount)));
    }

    [Fact]
    public async Task Enroll_wrong_codes_count_towards_failed_auth_limiter()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();
        var failedAuth = app.Services.GetRequiredService<FailedAuthLimiter>();
        // TestServer has no remote address: the limiter keys it as "unknown", like a null IP.
        for (var i = 0; i < 29; i++) Assert.True(failedAuth.TryConsumeFailedAuth(null));

        var thirtieth = await PostEnrollAsync(client, NewCode(), "anna");
        Assert.Equal(HttpStatusCode.Forbidden, thirtieth.StatusCode);
        Assert.Equal("bad_code", await ErrorOfAsync(thirtieth));

        Assert.Equal(HttpStatusCode.TooManyRequests, (await PostEnrollAsync(client, NewCode(), "anna")).StatusCode);
        // Blocked IPs are refused before the code is checked, even with the right code.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await PostEnrollAsync(client, code, "anna")).StatusCode);
    }

    [Fact]
    public async Task Enroll_creates_plugin_account_with_lowest_free_desk()
    {
        var code = NewCode();
        using var app = NewApp(code);
        await TestUsers.AddUserAsync(app, "ala", "Haslo12345!", desk: 1);
        var client = app.CreateHttpsClient();

        var body = await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna", "laptop-1"));

        Assert.Equal(2, body.GetProperty("desk").GetInt32());
        Assert.Equal("anna", body.GetProperty("displayName").GetString());
        var key = body.GetProperty("key").GetString()!;
        Assert.StartsWith("ato_", key);

        var user = Db(app, db => db.Users.AsNoTracking().Single(u => u.DisplayName == "anna"));
        Assert.True(user.IsPluginAccount);
        Assert.Equal("", user.PasswordHash);
        Assert.False(user.IsAdmin);
        Assert.True(user.IsActive);
        Assert.StartsWith("plugin-", user.Login);
        Assert.Equal(2, user.Desk);
        Assert.Matches("^#[0-9A-Fa-f]{6}$", user.Color);
        Assert.Equal("laptop-1", Db(app, db => db.ApiKeys.Single(k => k.UserId == user.Id).Name));
        Assert.True(app.Services.GetRequiredService<UserDirectory>().IsVisible(user.Id));

        var ingest = app.CreateHttpsClient();
        ingest.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        var events = await ingest.PostAsync("/api/v1/events", new StringContent(ReadEvent, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.Accepted, events.StatusCode);
    }

    [Fact]
    public async Task Enroll_when_every_desk_is_taken_grows_the_office_by_a_pair()
    {
        var code = NewCode();
        using var app = NewApp(code);
        for (var desk = 1; desk <= DeskPlan.MinDesks; desk++)
            await TestUsers.AddUserAsync(app, $"user{desk}", "Haslo12345!", desk: desk);
        var directory = app.Services.GetRequiredService<UserDirectory>();
        await directory.ReloadAsync();
        Assert.Equal(DeskPlan.MinDesks, directory.DeskCount);
        var client = app.CreateHttpsClient();

        var body = await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna"));

        Assert.Equal(DeskPlan.MinDesks + 1, body.GetProperty("desk").GetInt32());
        var user = Db(app, db => db.Users.AsNoTracking().Single(u => u.DisplayName == "anna"));
        Assert.Equal(DeskPlan.MinDesks + 1, user.Desk);
        Assert.Equal("plugin", Db(app, db => db.ApiKeys.Single(k => k.UserId == user.Id).Name));
        Assert.True(directory.IsVisible(user.Id));
        Assert.Equal(DeskPlan.MinDesks + 2, directory.DeskCount);
    }

    [Fact]
    public async Task Enroll_same_name_adds_key_to_same_account()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();

        var first = await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna", "laptop-1"));
        var second = await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna", "laptop-2"));

        Assert.NotEqual(first.GetProperty("key").GetString(), second.GetProperty("key").GetString());
        Assert.Equal(first.GetProperty("desk").GetInt32(), second.GetProperty("desk").GetInt32());
        var users = Db(app, db => db.Users.AsNoTracking().Where(u => u.IsPluginAccount).ToList());
        var user = Assert.Single(users);
        Assert.Equal(1, user.Desk);
        Assert.Equal(2, ActiveKeyCount(app, user.Id));
        var names = Db(app, db => db.ApiKeys.Where(k => k.UserId == user.Id).OrderBy(k => k.Id).Select(k => k.Name).ToList());
        Assert.Equal(["laptop-1", "laptop-2"], names);
    }

    [Fact]
    public async Task Enroll_name_matching_ignores_case_whitespace_and_unicode_form()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();
        var decomposed = "  Zażółć   Gęśl ".Normalize(NormalizationForm.FormD);
        Assert.NotEqual("  Zażółć   Gęśl ", decomposed);

        var first = await CreatedBodyAsync(await PostEnrollAsync(client, code, decomposed, "a"));
        var second = await CreatedBodyAsync(await PostEnrollAsync(client, code, "zażółć gęśl".Normalize(NormalizationForm.FormC), "b"));

        Assert.Equal("Zażółć Gęśl", first.GetProperty("displayName").GetString());
        Assert.Equal("Zażółć Gęśl", second.GetProperty("displayName").GetString());
        var user = Assert.Single(Db(app, db => db.Users.AsNoTracking().Where(u => u.IsPluginAccount).ToList()));
        Assert.Equal("Zażółć Gęśl", user.DisplayName);
        Assert.True(user.DisplayName.IsNormalized(NormalizationForm.FormC));
        Assert.Equal(2, ActiveKeyCount(app, user.Id));

        Assert.Equal(HttpStatusCode.BadRequest, (await PostEnrollAsync(client, code, "an\u0007na")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await PostEnrollAsync(client, code, new string('a', 101))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await PostEnrollAsync(client, code, "   ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await PostEnrollAsync(client, code, null)).StatusCode);
        Assert.Single(Db(app, db => db.Users.Where(u => u.IsPluginAccount).ToList()));
    }

    [Fact]
    public async Task Enroll_accepts_name_of_100_characters()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();
        var name = new string('a', 100);

        var body = await CreatedBodyAsync(await PostEnrollAsync(client, code, name));

        Assert.Equal(name, body.GetProperty("displayName").GetString());
    }

    [Fact]
    public async Task Enroll_collides_with_password_account_and_admin()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var alaId = await TestUsers.AddUserAsync(app, "ala", "Haslo12345!");
        var adminId = TestUsers.AdminId(app);
        var client = app.CreateHttpsClient();

        foreach (var name in new[] { "ADMIN", " Ala " })
        {
            var response = await PostEnrollAsync(client, code, name);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal("name_taken", await ErrorOfAsync(response));
        }

        Assert.Equal(0, ActiveKeyCount(app, alaId));
        Assert.Equal(0, ActiveKeyCount(app, adminId));
        Assert.Equal(0, Db(app, db => db.Users.Count(u => u.IsPluginAccount)));
    }

    [Fact]
    public async Task Enroll_collides_with_inactive_password_account()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var olaId = await TestUsers.AddUserAsync(app, "ola", "Haslo12345!", isActive: false);
        var client = app.CreateHttpsClient();

        var response = await PostEnrollAsync(client, code, "Ola");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("name_taken", await ErrorOfAsync(response));
        Assert.Equal(0, ActiveKeyCount(app, olaId));
    }

    [Fact]
    public async Task Enroll_blocked_plugin_account_returns_403_blocked()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();
        await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna"));
        var user = Db(app, db => db.Users.AsNoTracking().Single(u => u.IsPluginAccount));
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var block = await admin.PutAsJsonAsync($"/api/admin/users/{user.Id}",
            new { displayName = user.DisplayName, color = user.Color, desk = user.Desk, isAdmin = false, isActive = false });
        Assert.Equal(HttpStatusCode.NoContent, block.StatusCode);

        var response = await PostEnrollAsync(client, code, "Anna");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("blocked", await ErrorOfAsync(response));
        Assert.Equal(0, ActiveKeyCount(app, user.Id));
    }

    [Fact]
    public async Task Enroll_is_rate_limited_per_ip()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();

        for (var i = 0; i < 10; i++)
            await CreatedBodyAsync(await PostEnrollAsync(client, code, "anna", $"m{i}"));

        Assert.Equal(HttpStatusCode.TooManyRequests, (await PostEnrollAsync(client, code, "anna", "m10")).StatusCode);
    }

    [Fact]
    public async Task Enroll_body_over_4096_bytes_returns_413()
    {
        var code = NewCode();
        using var app = NewApp(code);
        var client = app.CreateHttpsClient();
        var json = JsonSerializer.Serialize(new { code, displayName = "anna", machine = new string('x', 5000) });

        var response = await client.PostAsync(Url, new StringContent(json, Encoding.UTF8, "application/json"));
        // Routing also accepts other casing and a trailing slash: the cap must too.
        var variant = await client.PostAsync("/API/v1/Enroll/", new StringContent(json, Encoding.UTF8, "application/json"));
        var chunkedContent = new StreamContent(new MemoryStream(Encoding.UTF8.GetBytes(json)));
        chunkedContent.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        var chunkedRequest = new HttpRequestMessage(HttpMethod.Post, Url) { Content = chunkedContent };
        chunkedRequest.Headers.TransferEncodingChunked = true;
        var chunked = await client.SendAsync(chunkedRequest);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, variant.StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, chunked.StatusCode);
        Assert.Equal(0, Db(app, db => db.Users.Count(u => u.IsPluginAccount)));
    }
}
