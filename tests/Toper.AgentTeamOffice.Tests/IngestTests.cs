using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class IngestTests
{
    private const string Url = "/api/v1/events";

    private static async Task<(TestApp App, HttpClient Client, ResolvedKey Key, int UserId, string Plaintext)> SetupAsync(
        IDictionary<string, string?>? settings = null)
    {
        var all = new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
        };
        if (settings is not null) foreach (var (k, v) in settings) all[k] = v;
        var app = new TestApp(all);
        _ = app.Server;
        var keys = app.Services.GetRequiredService<ApiKeyService>();
        var userId = TestUsers.AdminId(app);
        var (_, plaintext) = await keys.CreateAsync(userId, "laptop");
        var resolved = (await keys.ResolveAsync(plaintext))!;
        var client = app.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", plaintext);
        return (app, client, resolved, userId, plaintext);
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private const string ReadEvent =
        """{"protocol":1,"event":"PreToolUse","sessionId":"s1","tool":"Read","folder":"app"}""";

    [Fact]
    public async Task Valid_event_returns_202_and_updates_state()
    {
        var (app, client, _, userId, _) = await SetupAsync();
        using var _a = app;

        var response = await client.PostAsync(Url, Body(ReadEvent));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var (sessions, _) = app.Services.GetRequiredService<OfficeState>().Live();
        var session = Assert.Single(sessions);
        Assert.Equal(userId, session.UserId);
        Assert.Equal(ActorState.Library, session.State);
        Assert.Equal("app", session.Folder);
    }

    [Fact]
    public async Task Batch_array_is_accepted()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = $"[{ReadEvent},{ReadEvent.Replace("s1", "s2")}]";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var (sessions, _) = app.Services.GetRequiredService<OfficeState>().Live();
        Assert.Equal(2, sessions.Count);
    }

    [Fact]
    public async Task Batch_skips_invalid_elements_but_applies_valid_ones()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = $$"""[{"protocol":1,"event":"Stop"},42,{{ReadEvent}}]""";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var (sessions, _) = app.Services.GetRequiredService<OfficeState>().Live();
        Assert.Single(sessions);
    }

    [Fact]
    public async Task Batch_without_any_valid_element_returns_400()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var response = await client.PostAsync(Url, Body("""[{"protocol":1,"event":"Stop"},{"protocol":1}]"""));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Batch_over_50_elements_returns_400()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = "[" + string.Join(",", Enumerable.Repeat(ReadEvent, 51)) + "]";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Invalid_json_returns_400()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var response = await client.PostAsync(Url, Body("{not json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Oversized_body_returns_413()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = $$"""{"protocol":1,"event":"Stop","sessionId":"s1","title":"{{new string('x', 70_000)}}"}""";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }

    [Fact]
    public async Task Missing_key_401()
    {
        var (app, _, _, _, _) = await SetupAsync();
        using var _a = app;

        var response = await app.CreateHttpsClient().PostAsync(Url, Body(ReadEvent));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Empty(app.Services.GetRequiredService<OfficeState>().Live().Item1);
    }

    [Fact]
    public async Task Revoked_key_401()
    {
        var (app, client, key, _, _) = await SetupAsync();
        using var _a = app;
        await app.Services.GetRequiredService<ApiKeyService>().RevokeAsync(key.KeyId);

        var response = await client.PostAsync(Url, Body(ReadEvent));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Repeated_failed_auth_from_one_ip_returns_429()
    {
        var (app, _, _, _, _) = await SetupAsync(new Dictionary<string, string?>
        {
            ["ATO_INGEST_PER_KEY_PER_SECOND"] = "1000",
        });
        using var _a = app;
        var anon = app.CreateHttpsClient();

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 40; i++)
            statuses.Add((await anon.PostAsync(Url, Body(ReadEvent))).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, statuses[0]);
        Assert.Contains(HttpStatusCode.TooManyRequests, statuses);
    }

    [Fact]
    public async Task Protocol_2_returns_426()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var response = await client.PostAsync(Url, Body(ReadEvent.Replace("\"protocol\":1", "\"protocol\":2")));

        Assert.Equal(HttpStatusCode.UpgradeRequired, response.StatusCode);
    }

    [Fact]
    public async Task Protocol_mismatch_in_any_element_applies_nothing()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = $"[{ReadEvent},{ReadEvent.Replace("\"protocol\":1", "\"protocol\":2").Replace("s1", "s2")}]";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.UpgradeRequired, response.StatusCode);
        Assert.Empty(app.Services.GetRequiredService<OfficeState>().Live().Item1);
    }

    [Fact]
    public async Task Unknown_fields_are_ignored()
    {
        var (app, client, _, _, _) = await SetupAsync();
        using var _a = app;

        var json = """{"protocol":1,"event":"PreToolUse","sessionId":"s1","tool":"Read","prompt":"SECRET","toolInput":{"x":"SECRET"}}""";
        var response = await client.PostAsync(Url, Body(json));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var (sessions, subagents) = app.Services.GetRequiredService<OfficeState>().Live();
        Assert.DoesNotContain("SECRET", System.Text.Json.JsonSerializer.Serialize(new object[] { sessions, subagents }));
    }

    [Fact]
    public async Task Ingest_rate_limited_returns_429()
    {
        var (app, client, _, _, _) = await SetupAsync(new Dictionary<string, string?>
        {
            ["ATO_INGEST_PER_KEY_PER_SECOND"] = "1",
        });
        using var _a = app;

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 10; i++)
            statuses.Add((await client.PostAsync(Url, Body(ReadEvent))).StatusCode);

        Assert.Equal(HttpStatusCode.Accepted, statuses[0]);
        Assert.Contains(HttpStatusCode.TooManyRequests, statuses);
    }
}
