using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class PluginAccountTests
{
    private const string Url = "/api/v1/me/name";

    private sealed class RecordingSink : IOfficeSink
    {
        public ConcurrentQueue<OfficeDelta> Deltas { get; } = new();
        public void Publish(IReadOnlyList<OfficeDelta> deltas) { foreach (var d in deltas) Deltas.Enqueue(d); }
    }

    private static TestApp NewApp(RecordingSink? sink = null)
    {
        var app = new TestApp(
            new Dictionary<string, string?>
            {
                ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
                ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            },
            services: sink is null ? null : s =>
            {
                s.RemoveAll<IOfficeSink>();
                s.AddSingleton<IOfficeSink>(sink);
            });
        _ = app.Server;
        return app;
    }

    private static Task<HttpResponseMessage> RenameAsync(TestApp app, string key, string? name) =>
        TestUsers.BearerClient(app, key).PutAsJsonAsync(Url, new { displayName = name });

    private static User LoadUser(TestApp app, int id)
    {
        using var scope = app.Services.CreateScope();
        return scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.AsNoTracking().Single(u => u.Id == id);
    }

    private static async Task<string?> ErrorOfAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString();

    [Fact]
    public async Task Rename_changes_display_name_in_place_and_broadcasts()
    {
        var sink = new RecordingSink();
        using var app = NewApp(sink);
        var id = await TestUsers.AddPluginUserAsync(app, "anna", desk: 2);
        await app.Services.GetRequiredService<UserDirectory>().ReloadAsync();
        var (keyId, key) = await TestUsers.AddKeyAsync(app, id);
        var browser = await TestUsers.LoggedInPluginClientAsync(app, id);
        sink.Deltas.Clear();

        var response = await RenameAsync(app, key, "  Anna   Nowak ");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Anna Nowak", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("displayName").GetString());
        var user = LoadUser(app, id);
        Assert.Equal("Anna Nowak", user.DisplayName);
        Assert.Equal(2, user.Desk);
        Assert.True(user.IsPluginAccount);
        // The key and the browser session stay valid.
        Assert.Equal(keyId, (await app.Services.GetRequiredService<ApiKeyService>().ResolveAsync(key))?.KeyId);
        var me = await browser.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.Equal("Anna Nowak", me.GetProperty("displayName").GetString());
        var updated = Assert.Single(sink.Deltas.OfType<UserUpdated>());
        Assert.Equal(new UserView(id, "Anna Nowak", user.Color, 2), updated.User);
        Assert.Equal("Anna Nowak", app.Services.GetRequiredService<UserDirectory>().Find(id)!.DisplayName);
    }

    [Fact]
    public async Task Rename_to_name_of_password_account_or_other_plugin_account_returns_409()
    {
        using var app = NewApp();
        await TestUsers.AddUserAsync(app, "ola", "Haslo12345!", isActive: false);
        await TestUsers.AddPluginUserAsync(app, "Ewa");
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);

        foreach (var name in new[] { "OLA", " admin ", "ewa" })
        {
            var response = await RenameAsync(app, key, name);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal("name_taken", await ErrorOfAsync(response));
        }

        Assert.Equal("anna", LoadUser(app, id).DisplayName);
    }

    [Fact]
    public async Task Rename_to_own_name_in_other_case_is_allowed()
    {
        using var app = NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);

        var response = await RenameAsync(app, key, "ANNA");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("ANNA", LoadUser(app, id).DisplayName);
    }

    [Fact]
    public async Task Rename_for_password_account_returns_403()
    {
        using var app = NewApp();
        var id = await TestUsers.AddUserAsync(app, "ala", "Haslo12345!");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);

        var response = await RenameAsync(app, key, "Alicja");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("ala", LoadUser(app, id).DisplayName);
    }

    [Fact]
    public async Task Rename_with_revoked_key_returns_401()
    {
        using var app = NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (keyId, key) = await TestUsers.AddKeyAsync(app, id);
        await app.Services.GetRequiredService<ApiKeyService>().RevokeAsync(keyId);

        Assert.Equal(HttpStatusCode.Unauthorized, (await RenameAsync(app, key, "Anna Nowak")).StatusCode);
        var anonymous = await app.CreateHttpsClient().PutAsJsonAsync(Url, new { displayName = "Anna Nowak" });
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal("anna", LoadUser(app, id).DisplayName);
    }

    [Fact]
    public async Task Rename_validation_matches_enroll()
    {
        using var app = NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);

        Assert.Equal(HttpStatusCode.BadRequest, (await RenameAsync(app, key, new string('a', 101))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await RenameAsync(app, key, "   ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await RenameAsync(app, key, "an\u0007na")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await RenameAsync(app, key, null)).StatusCode);
        var malformed = await TestUsers.BearerClient(app, key)
            .PutAsync(Url, new StringContent("{", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, malformed.StatusCode);
        Assert.Equal("anna", LoadUser(app, id).DisplayName);

        Assert.Equal(HttpStatusCode.OK, (await RenameAsync(app, key, new string('b', 100))).StatusCode);
    }

    [Fact]
    public async Task Rename_body_over_4096_bytes_returns_413()
    {
        using var app = NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);
        var json = JsonSerializer.Serialize(new { displayName = "Anna", padding = new string('x', 5000) });

        var response = await TestUsers.BearerClient(app, key)
            .PutAsync(Url, new StringContent(json, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal("anna", LoadUser(app, id).DisplayName);
    }
}
