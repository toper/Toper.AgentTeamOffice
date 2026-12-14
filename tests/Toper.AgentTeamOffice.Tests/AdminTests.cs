using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class AdminTests
{
    private const string Pass = "Haslo12345!";
    private const string IngestUrl = "/api/v1/events";
    private const string ReadEvent = """{"protocol":1,"event":"PreToolUse","sessionId":"s1","tool":"Read","folder":"app"}""";

    private static async Task<(TestApp App, HttpClient Admin)> SetupAsync()
    {
        var app = TestUsers.NewApp();
        _ = app.Server;
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        return (app, admin);
    }

    private static object NewUser(string login, int? desk = null, string password = Pass, string color = "#112233", bool isAdmin = false) =>
        new { login, displayName = login, password, color, desk, isAdmin };

    private static object Update(int? desk = null, bool isAdmin = false, bool isActive = true, string color = "#112233") =>
        new { displayName = "X", color, desk, isAdmin, isActive };

    private static async Task<int> CreateAsync(HttpClient admin, object body)
    {
        var response = await admin.PostAsJsonAsync("/api/admin/users", body);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    private static async Task<HttpClient> IngestClientAsync(TestApp app, int userId)
    {
        var (_, plaintext) = await app.Services.GetRequiredService<ApiKeyService>().CreateAsync(userId, "laptop");
        var client = app.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", plaintext);
        return client;
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    [Fact]
    public async Task Non_admin_gets_403()
    {
        var (app, _) = await SetupAsync();
        using var _a = app;
        await TestUsers.AddUserAsync(app, "ala", Pass);
        var ala = await TestUsers.LoggedInClientAsync(app, "ala", Pass);

        Assert.Equal(HttpStatusCode.Forbidden, (await ala.GetAsync("/api/admin/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateHttpsClient().GetAsync("/api/admin/users")).StatusCode);
    }

    [Fact]
    public async Task Settings_expose_desk_count_to_admins_only()
    {
        using var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
        });
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        await TestUsers.AddUserAsync(app, "ala", Pass);
        var ala = await TestUsers.LoggedInClientAsync(app, "ala", Pass);

        var settings = await admin.GetFromJsonAsync<JsonElement>("/api/admin/settings");
        // An empty office has DeskPlan.MinDesks desks; an admin may also assign the next pair.
        Assert.Equal(DeskPlan.MinDesks + 2, settings.GetProperty("deskCount").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await ala.GetAsync("/api/admin/settings")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateHttpsClient().GetAsync("/api/admin/settings")).StatusCode);
    }

    [Fact]
    public async Task Create_user_and_assign_desk()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;

        var id = await CreateAsync(admin, NewUser("ala", desk: 3));

        var users = await admin.GetFromJsonAsync<JsonElement>("/api/admin/users");
        var ala = users.EnumerateArray().Single(u => u.GetProperty("id").GetInt32() == id);
        Assert.Equal(3, ala.GetProperty("desk").GetInt32());
        Assert.Equal("#112233", ala.GetProperty("color").GetString());
        Assert.True(ala.GetProperty("isActive").GetBoolean());
        Assert.Equal(0, ala.GetProperty("keyCount").GetInt32());
        Assert.True(app.Services.GetRequiredService<UserDirectory>().IsVisible(id));
        await TestUsers.LoggedInClientAsync(app, "ala", Pass);
    }

    [Fact]
    public async Task Duplicate_desk_returns_409()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        await CreateAsync(admin, NewUser("ala", desk: 3));

        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("ola", desk: 3))).StatusCode);

        var ola = await CreateAsync(admin, NewUser("ola", desk: 4));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/admin/users/{ola}", Update(desk: 3))).StatusCode);
    }

    [Fact]
    public async Task Duplicate_login_is_case_insensitive_409()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        await CreateAsync(admin, NewUser("Ala"));

        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("aLA"))).StatusCode);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(DeskPlan.MinDesks + 3)]
    public async Task Desk_out_of_range_returns_400(int desk)
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("ala", desk: desk))).StatusCode);
        var id = await CreateAsync(admin, NewUser("ola"));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: desk))).StatusCode);
    }

    [Fact]
    public async Task Invalid_password_or_color_returns_400()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("a1", password: "short"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("a2", password: new string('x', 257)))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/users", NewUser("a3", color: "red"))).StatusCode);
        var id = await CreateAsync(admin, NewUser("ok"));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "short" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = new string('x', 257) })).StatusCode);
    }

    [Fact]
    public async Task Reset_password_changes_login_password()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala"));

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "NoweHaslo12345" })).StatusCode);

        await TestUsers.LoggedInClientAsync(app, "ala", "NoweHaslo12345");
        var old = await app.CreateHttpsClient().PostAsJsonAsync("/api/auth/login", new { login = "ala", password = Pass });
        Assert.Equal(HttpStatusCode.Unauthorized, old.StatusCode);
    }

    [Fact]
    public async Task Deactivate_user_revokes_keys_and_next_ingest_is_401()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 2, isActive: false))).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);
        var keys = await admin.GetFromJsonAsync<JsonElement>("/api/admin/keys");
        var key = Assert.Single(keys.EnumerateArray());
        Assert.NotEqual(JsonValueKind.Null, key.GetProperty("revokedAt").ValueKind);
        Assert.False(app.Services.GetRequiredService<UserDirectory>().IsVisible(id));
    }

    [Fact]
    public async Task Admin_revokes_key_then_ingest_401()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);
        var keys = await admin.GetFromJsonAsync<JsonElement>("/api/admin/keys");
        var key = Assert.Single(keys.EnumerateArray());
        Assert.Equal("ala", key.GetProperty("userDisplayName").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/keys/{key.GetProperty("id").GetInt32()}")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);
    }

    [Fact]
    public async Task Admin_cannot_deactivate_or_demote_self()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var me = TestUsers.AdminId(app);

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/users/{me}", Update(isAdmin: true, isActive: false))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/users/{me}", Update(isAdmin: false))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{me}", Update(isAdmin: true))).StatusCode);
    }

    [Fact]
    public async Task Demoted_admin_loses_admin_access()
    {
        var (app, adminA) = await SetupAsync();
        using var _a = app;
        var b = await CreateAsync(adminA, NewUser("bob", isAdmin: true));
        var adminB = await TestUsers.LoggedInClientAsync(app, "bob", Pass);
        Assert.Equal(HttpStatusCode.OK, (await adminB.GetAsync("/api/admin/users")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await adminA.PutAsJsonAsync($"/api/admin/users/{b}", Update(isAdmin: false))).StatusCode);

        var after = (await adminB.GetAsync("/api/admin/users")).StatusCode;
        Assert.True(after is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden, $"was {after}");
    }

    [Fact]
    public async Task Deactivate_user_removes_sessions_from_office_and_broadcasts()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);

        var login = await app.CreateHttpsClient().PostAsJsonAsync("/api/auth/login",
            new { login = TestUsers.AdminLogin, password = TestUsers.AdminPassword });
        var cookie = string.Join("; ", login.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
        await using var connection = new HubConnectionBuilder()
            .WithUrl(app.Server.BaseAddress + "hubs/office", o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
                o.Headers["Cookie"] = cookie;
            })
            .Build();
        var sessionRemoved = Channel.CreateUnbounded<JsonElement>();
        var userRemoved = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>("sessionRemoved", p => sessionRemoved.Writer.TryWrite(p));
        connection.On<JsonElement>("userRemoved", p => userRemoved.Writer.TryWrite(p));
        await connection.StartAsync();

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 2, isActive: false))).StatusCode);

        Assert.Empty(app.Services.GetRequiredService<OfficeState>().Live().Item1);
        var removedSession = await NextAsync(sessionRemoved, app);
        Assert.Equal($"{id}:s1", removedSession.GetProperty("key").GetString());
        var removedUser = await NextAsync(userRemoved, app);
        Assert.Equal(id, removedUser.GetProperty("userId").GetInt32());
    }

    private static async Task<(HubConnection Connection, Dictionary<string, Channel<JsonElement>> Channels)> ConnectHubAsync(
        TestApp app, params string[] methods)
    {
        var login = await app.CreateHttpsClient().PostAsJsonAsync("/api/auth/login",
            new { login = TestUsers.AdminLogin, password = TestUsers.AdminPassword });
        var cookie = string.Join("; ", login.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
        var connection = new HubConnectionBuilder()
            .WithUrl(app.Server.BaseAddress + "hubs/office", o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
                o.Headers["Cookie"] = cookie;
            })
            .Build();
        var channels = new Dictionary<string, Channel<JsonElement>>();
        foreach (var method in methods)
        {
            var channel = Channel.CreateUnbounded<JsonElement>();
            channels[method] = channel;
            connection.On<JsonElement>(method, p => channel.Writer.TryWrite(p));
        }
        await connection.StartAsync();
        return (connection, channels);
    }

    [Fact]
    public async Task Removing_desk_removes_user_and_sessions_from_office()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);
        var (connection, ch) = await ConnectHubAsync(app, "sessionRemoved", "userRemoved");
        await using var _c = connection;

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: null))).StatusCode);

        Assert.DoesNotContain(app.Services.GetRequiredService<OfficeState>().Live().Item1, s => s.UserId == id);
        Assert.Equal($"{id}:s1", (await NextAsync(ch["sessionRemoved"], app)).GetProperty("key").GetString());
        Assert.Equal(id, (await NextAsync(ch["userRemoved"], app)).GetProperty("userId").GetInt32());
    }

    [Fact]
    public async Task Reactivated_user_can_ingest_again()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 2, isActive: false))).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 2, isActive: true))).StatusCode);
        var ingest = await IngestClientAsync(app, id); // old keys were revoked on deactivation
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);

        Assert.Contains(app.Services.GetRequiredService<OfficeState>().Live().Item1, s => s.UserId == id);
    }

    [Fact]
    public async Task Active_user_without_desk_still_ingests()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: null))).StatusCode);

        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);

        Assert.Contains(app.Services.GetRequiredService<OfficeState>().Live().Item1, s => s.UserId == id);
    }

    [Fact]
    public async Task User_becoming_visible_broadcasts_their_live_sessions_and_subagents()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala")); // no desk: active but not visible in the office
        var ingest = await IngestClientAsync(app, id);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl, Body(ReadEvent))).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await ingest.PostAsync(IngestUrl,
            Body("""{"protocol":1,"event":"PreToolUse","sessionId":"s1","agentId":"a1","tool":"Grep"}"""))).StatusCode);
        // The ingest deltas go out now, while the user is invisible, so they are dropped.
        await app.Services.GetRequiredService<OfficeBroadcaster>().FlushAsync();
        var (connection, ch) = await ConnectHubAsync(app, "userUpdated", "sessionUpdated", "subagentUpdated");
        await using var _c = connection;

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 3))).StatusCode);

        Assert.Equal(id, (await NextAsync(ch["userUpdated"], app)).GetProperty("id").GetInt32());
        Assert.Equal($"{id}:s1", (await NextAsync(ch["sessionUpdated"], app)).GetProperty("key").GetString());
        Assert.Equal($"{id}:s1:a1", (await NextAsync(ch["subagentUpdated"], app)).GetProperty("key").GetString());
    }

    [Fact]
    public async Task Assigning_a_desk_beyond_the_office_grows_it_for_everyone()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        await app.Services.GetRequiredService<OfficeBroadcaster>().FlushAsync(); // the initial count goes out
        var (connection, ch) = await ConnectHubAsync(app, "deskCountChanged", "userUpdated");
        await using var _c = connection;

        var id = await CreateAsync(admin, NewUser("ala", desk: DeskPlan.MinDesks + 1));

        Assert.Equal(DeskPlan.MinDesks + 2, (await NextAsync(ch["deskCountChanged"], app)).GetProperty("deskCount").GetInt32());
        Assert.Equal(id, (await NextAsync(ch["userUpdated"], app)).GetProperty("id").GetInt32());
        var settings = await admin.GetFromJsonAsync<JsonElement>("/api/admin/settings");
        Assert.Equal(DeskPlan.MinDesks + 4, settings.GetProperty("deskCount").GetInt32());
    }

    [Fact]
    public async Task Editing_visible_user_broadcasts_userUpdated()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateAsync(admin, NewUser("ala", desk: 2));
        var (connection, ch) = await ConnectHubAsync(app, "userUpdated");
        await using var _c = connection;

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Update(desk: 2, color: "#AABBCC"))).StatusCode);

        var payload = await NextAsync(ch["userUpdated"], app);
        Assert.Equal(id, payload.GetProperty("id").GetInt32());
        Assert.Equal("#AABBCC", payload.GetProperty("color").GetString());
    }

    [Fact]
    public async Task Unknown_ids_return_404()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;

        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync("/api/admin/keys/9999")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync("/api/admin/users/9999", Update())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync("/api/admin/users/9999/reset-password", new { password = "NoweHaslo12345" })).StatusCode);
    }

    private static object Rename(string displayName, bool isAdmin = false) =>
        new { displayName, color = "#112233", desk = (int?)null, isAdmin, isActive = true };

    private static string DisplayNameOf(TestApp app, int id)
    {
        using var scope = app.Services.CreateScope();
        return scope.ServiceProvider.GetRequiredService<Toper.AgentTeamOffice.Web.Data.AppDbContext>().Users.Single(u => u.Id == id).DisplayName;
    }

    [Fact]
    public async Task Admin_cannot_make_plugin_account_admin()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await TestUsers.AddPluginUserAsync(app, "anna");

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Rename("anna", isAdmin: true))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", Rename("anna"))).StatusCode);
    }

    [Fact]
    public async Task Admin_cannot_reset_plugin_account_password()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await TestUsers.AddPluginUserAsync(app, "anna");

        var response = await admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "NoweHaslo12345" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var scope = app.Services.CreateScope();
        Assert.Equal("", scope.ServiceProvider.GetRequiredService<Toper.AgentTeamOffice.Web.Data.AppDbContext>().Users.Single(u => u.Id == id).PasswordHash);
    }

    [Fact]
    public async Task Admin_rename_of_plugin_account_to_taken_name_returns_409()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var anna = await TestUsers.AddPluginUserAsync(app, "anna");
        await TestUsers.AddPluginUserAsync(app, "Ola");
        await TestUsers.AddUserAsync(app, "ala", Pass, isActive: false);

        var taken = await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename("  OLA "));
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal("name_taken", (await taken.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename("ALA"))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename("Admin"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename("an\u0007na"))).StatusCode);
        Assert.Equal("anna", DisplayNameOf(app, anna));

        // Its own name in another form is not a collision; the stored name is normalized.
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename(" Anna   Nowak "))).StatusCode);
        Assert.Equal("Anna Nowak", DisplayNameOf(app, anna));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{anna}", Rename("ANNA NOWAK"))).StatusCode);
    }

    [Fact]
    public async Task Admin_create_or_rename_password_account_to_plugin_account_name_returns_409()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        await TestUsers.AddPluginUserAsync(app, "anna");
        var ala = await TestUsers.AddUserAsync(app, "ala", Pass);

        var create = await admin.PostAsJsonAsync("/api/admin/users",
            new { login = "anna2", displayName = " ANNA ", password = Pass, color = "#112233", desk = (int?)null, isAdmin = false });
        Assert.Equal(HttpStatusCode.Conflict, create.StatusCode);
        Assert.Equal("name_taken", (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());

        var rename = await admin.PutAsJsonAsync($"/api/admin/users/{ala}", Rename("Anna"));
        Assert.Equal(HttpStatusCode.Conflict, rename.StatusCode);
        Assert.Equal("name_taken", (await rename.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal("ala", DisplayNameOf(app, ala));

        // Password accounts may still share a name with each other.
        await CreateAsync(admin, new { login = "ala2", displayName = "Ala", password = Pass, color = "#112233", desk = (int?)null, isAdmin = false });
    }

    [Fact]
    public async Task Admin_name_writes_wait_for_the_plugin_account_gate()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var ala = await TestUsers.AddUserAsync(app, "ala", Pass);
        var accounts = app.Services.GetRequiredService<Toper.AgentTeamOffice.Web.Plugin.PluginAccountService>();
        Task<HttpResponseMessage> create = null!, rename = null!;

        // While the gate is held (as by an enrollment that has just found the names free), the admin's writes must
        // wait; once the enrollment's account exists they see it and refuse the name.
        await accounts.RunExclusiveAsync(async () =>
        {
            create = admin.PostAsJsonAsync("/api/admin/users", NewUser("ewa"));
            rename = admin.PutAsJsonAsync($"/api/admin/users/{ala}", Rename("Zofia"));
            await Task.Delay(TimeSpan.FromMilliseconds(500));
            Assert.False(create.IsCompleted);
            Assert.False(rename.IsCompleted);
            await TestUsers.AddPluginUserAsync(app, "Ewa");
            await TestUsers.AddPluginUserAsync(app, "zofia");
            return 0;
        });

        Assert.Equal(HttpStatusCode.Conflict, (await create).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await rename).StatusCode);
        Assert.Equal("ala", DisplayNameOf(app, ala));
    }

    [Fact]
    public async Task Admin_lists_isPluginAccount_on_users_and_keys()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var anna = await TestUsers.AddPluginUserAsync(app, "anna");
        var keys = app.Services.GetRequiredService<ApiKeyService>();
        await keys.CreateAsync(anna, "laptop");
        await keys.CreateAsync(TestUsers.AdminId(app), "pc");

        var users = await admin.GetFromJsonAsync<JsonElement>("/api/admin/users");
        var flags = users.EnumerateArray().ToDictionary(u => u.GetProperty("id").GetInt32(), u => u.GetProperty("isPluginAccount").GetBoolean());
        Assert.True(flags[anna]);
        Assert.False(flags[TestUsers.AdminId(app)]);

        var list = await admin.GetFromJsonAsync<JsonElement>("/api/admin/keys");
        var keyFlags = list.EnumerateArray().ToDictionary(k => k.GetProperty("name").GetString()!, k => k.GetProperty("isPluginAccount").GetBoolean());
        Assert.True(keyFlags["laptop"]);
        Assert.False(keyFlags["pc"]);
    }

    private static async Task<JsonElement> NextAsync(Channel<JsonElement> channel, TestApp app)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (true)
        {
            if (channel.Reader.TryRead(out var item)) return item;
            app.Time.Advance(TimeSpan.FromMilliseconds(100));
            await Task.Delay(20, cts.Token);
        }
    }
}
