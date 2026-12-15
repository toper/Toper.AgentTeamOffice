using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Toper.AgentTeamOffice.Web.Profile;

namespace Toper.AgentTeamOffice.Tests;

public class HookConfigTests
{
    private const string Url = "/api/profile/hook-config";
    private const string Key = "ato_abcdefgh_secretpart";

    private static readonly string[] AllEvents =
    [
        "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
        "SubagentStart", "SubagentStop", "Stop", "Notification", "PermissionRequest",
        "PreCompact", "StopFailure", "TaskCompleted",
    ];

    private static readonly string[] MatcherEvents =
        ["PreToolUse", "PostToolUse", "PostToolUseFailure", "Notification", "PermissionRequest"];

    [Fact]
    public void Windows_config_has_async_command_hooks_for_all_events()
    {
        var config = JsonDocument.Parse(HookConfigBuilder.Build("windows", "https://biuro.example.com", Key)).RootElement;

        var hooks = config.GetProperty("hooks");
        Assert.Equal(AllEvents.Order(), hooks.EnumerateObject().Select(p => p.Name).Order());
        foreach (var name in AllEvents)
        {
            var entry = Assert.Single(hooks.GetProperty(name).EnumerateArray());
            if (MatcherEvents.Contains(name)) Assert.Equal("*", entry.GetProperty("matcher").GetString());
            else Assert.False(entry.TryGetProperty("matcher", out _), $"{name} must not have a matcher");

            var hook = Assert.Single(entry.GetProperty("hooks").EnumerateArray());
            Assert.Equal("command", hook.GetProperty("type").GetString());
            Assert.True(hook.GetProperty("async").GetBoolean());
            Assert.Equal(
                "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"C:/Users/<UŻYTKOWNIK>/.claude/hooks/ato-hook.ps1\"",
                hook.GetProperty("command").GetString());
        }
    }

    [Fact]
    public void Unix_config_uses_bash_script()
    {
        var config = JsonDocument.Parse(HookConfigBuilder.Build("unix", "https://biuro.example.com", Key)).RootElement;

        var hook = config.GetProperty("hooks").GetProperty("Stop")[0].GetProperty("hooks")[0];
        Assert.Equal("bash \"$HOME/.claude/hooks/ato-hook.sh\"", hook.GetProperty("command").GetString());
    }

    [Fact]
    public void Contains_url_and_key_in_env()
    {
        var config = JsonDocument.Parse(HookConfigBuilder.Build("unix", "https://biuro.example.com", Key)).RootElement;

        var env = config.GetProperty("env");
        Assert.Equal("https://biuro.example.com", env.GetProperty("ATO_URL").GetString());
        Assert.Equal(Key, env.GetProperty("ATO_KEY").GetString());
    }

    [Fact]
    public async Task Endpoint_requires_auth()
    {
        using var app = TestUsers.NewApp();
        var client = app.CreateHttpsClient();

        var response = await client.PostAsJsonAsync(Url, new { os = "windows", key = Key });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Endpoint_returns_config_for_own_key()
    {
        using var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_PUBLIC_URL"] = "https://biuro.example.com/",
        });
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var created = await (await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var key = created.GetProperty("key").GetString()!;

        var response = await client.PostAsJsonAsync(Url, new { os = "unix", key });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("https://biuro.example.com/hooks/ato-hook.sh", body.GetProperty("scriptUrl").GetString());
        var instructions = body.GetProperty("instructions").EnumerateArray().Select(i => i.GetString()).ToList();
        Assert.NotEmpty(instructions);
        Assert.DoesNotContain(ProfileEndpoints.PublicUrlWarning, instructions);
        var settings = JsonDocument.Parse(body.GetProperty("settingsJson").GetString()!).RootElement;
        Assert.Equal(key, settings.GetProperty("env").GetProperty("ATO_KEY").GetString());
        Assert.Equal("https://biuro.example.com", settings.GetProperty("env").GetProperty("ATO_URL").GetString());
    }

    [Fact]
    public async Task Endpoint_warns_when_public_url_is_not_configured()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var created = await (await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();

        var response = await client.PostAsJsonAsync(Url, new { os = "windows", key = created.GetProperty("key").GetString() });

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("https://localhost/hooks/ato-hook.ps1", body.GetProperty("scriptUrl").GetString());
        Assert.Equal(ProfileEndpoints.PublicUrlWarning, body.GetProperty("instructions")[0].GetString());
    }

    [Theory]
    [InlineData("http://biuro.example.com", true)]
    [InlineData("https://biuro.example.com", false)]
    [InlineData("http://localhost:5000", false)]
    [InlineData("http://127.0.0.1:5000", false)]
    [InlineData("http://[::1]:5000", false)]
    [InlineData("http://127.0.0.2:5000", true)]
    public async Task Endpoint_warns_when_configured_public_url_would_send_key_unencrypted(string publicUrl, bool warns)
    {
        using var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_PUBLIC_URL"] = publicUrl,
        });
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var created = await (await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();

        var response = await client.PostAsJsonAsync(Url, new { os = "unix", key = created.GetProperty("key").GetString() });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var instructions = body.GetProperty("instructions").EnumerateArray().Select(i => i.GetString()).ToList();
        if (warns) Assert.Equal(ProfileEndpoints.InsecureUrlWarning, instructions[0]);
        else Assert.DoesNotContain(ProfileEndpoints.InsecureUrlWarning, instructions);
    }

    [Theory]
    [InlineData("windows", "not-a-key")]
    [InlineData("windows", "ato_abcdefgh_unknownsecret")]
    [InlineData("amiga", null)]
    public async Task Endpoint_rejects_bad_os_or_key_not_owned_by_caller(string os, string? key)
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var created = await (await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        key ??= created.GetProperty("key").GetString()!;

        var response = await client.PostAsJsonAsync(Url, new { os, key });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Endpoint_rejects_revoked_and_foreign_keys()
    {
        using var app = TestUsers.NewApp();
        await TestUsers.AddUserAsync(app, "ola", "HasloOli123!");
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var ola = await TestUsers.LoggedInClientAsync(app, "ola", "HasloOli123!");
        var created = await (await admin.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var key = created.GetProperty("key").GetString()!;

        Assert.Equal(HttpStatusCode.BadRequest, (await ola.PostAsJsonAsync(Url, new { os = "unix", key })).StatusCode);

        await admin.DeleteAsync($"/api/profile/keys/{created.GetProperty("id").GetInt32()}");
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync(Url, new { os = "unix", key })).StatusCode);
    }

    [Theory]
    [InlineData("ato-hook.ps1")]
    [InlineData("ato-hook.sh")]
    public async Task Script_download_requires_login(string file)
    {
        using var app = TestUsers.NewApp();
        var anonymous = app.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            AllowAutoRedirect = false,
        });
        var anonymousResponse = await anonymous.GetAsync($"/hooks/{file}");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var response = await client.GetAsync($"/hooks/{file}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("ATO_URL", await response.Content.ReadAsStringAsync());
    }
}
