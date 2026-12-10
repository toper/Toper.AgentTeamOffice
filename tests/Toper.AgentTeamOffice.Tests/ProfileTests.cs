using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace Toper.AgentTeamOffice.Tests;

public class ProfileTests
{
    [Fact]
    public async Task Profile_requires_authentication()
    {
        using var app = TestUsers.NewApp();
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/profile/keys")).StatusCode);
    }

    [Fact]
    public async Task Profile_create_key_returns_key_once()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);

        var created = await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" });

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var body = await created.Content.ReadFromJsonAsync<JsonElement>();
        var key = body.GetProperty("key").GetString()!;
        Assert.StartsWith("ato_" + body.GetProperty("prefix").GetString() + "_", key);
        Assert.Equal("laptop", body.GetProperty("name").GetString());

        var list = await client.GetFromJsonAsync<JsonElement>("/api/profile/keys");
        var item = Assert.Single(list.EnumerateArray());
        Assert.Equal(body.GetProperty("id").GetInt32(), item.GetProperty("id").GetInt32());
        Assert.False(item.TryGetProperty("key", out _));
        Assert.Equal(JsonValueKind.Null, item.GetProperty("lastUsedAt").ValueKind);
        Assert.Equal(JsonValueKind.Null, item.GetProperty("revokedAt").ValueKind);
    }

    [Fact]
    public async Task Create_key_with_empty_name_returns_400()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);

        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/profile/keys", new { name = "  " })).StatusCode);
    }

    [Fact]
    public async Task Delete_own_key_revokes_it()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var created = await (await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var id = created.GetProperty("id").GetInt32();

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/profile/keys/{id}")).StatusCode);

        var list = await client.GetFromJsonAsync<JsonElement>("/api/profile/keys");
        Assert.NotEqual(JsonValueKind.Null, list[0].GetProperty("revokedAt").ValueKind);
    }

    [Fact]
    public async Task Cannot_delete_someone_elses_key()
    {
        using var app = TestUsers.NewApp();
        await TestUsers.AddUserAsync(app, "ewa", "Haslo123456");
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        var ewa = await TestUsers.LoggedInClientAsync(app, "ewa", "Haslo123456");
        var created = await (await admin.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var id = created.GetProperty("id").GetInt32();

        Assert.Equal(HttpStatusCode.NotFound, (await ewa.DeleteAsync($"/api/profile/keys/{id}")).StatusCode);

        var list = await admin.GetFromJsonAsync<JsonElement>("/api/profile/keys");
        Assert.Equal(JsonValueKind.Null, list[0].GetProperty("revokedAt").ValueKind);
        Assert.Empty((await ewa.GetFromJsonAsync<JsonElement>("/api/profile/keys")).EnumerateArray());
    }

    [Fact]
    public async Task Change_password_requires_current()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);

        var wrongCurrent = await client.PostAsJsonAsync("/api/profile/password", new { current = "zle", @new = "NoweHaslo1234" });
        var tooShort = await client.PostAsJsonAsync("/api/profile/password", new { current = TestUsers.AdminPassword, @new = "krotkie" });
        var ok = await client.PostAsJsonAsync("/api/profile/password", new { current = TestUsers.AdminPassword, @new = "NoweHaslo1234" });

        Assert.Equal(HttpStatusCode.BadRequest, wrongCurrent.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooShort.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);

        var fresh = app.CreateHttpsClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await fresh.PostAsJsonAsync("/api/auth/login", new { login = TestUsers.AdminLogin, password = TestUsers.AdminPassword })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await fresh.PostAsJsonAsync("/api/auth/login", new { login = TestUsers.AdminLogin, password = "NoweHaslo1234" })).StatusCode);
    }

    [Fact]
    public async Task Change_password_rejects_password_over_max_length()
    {
        using var app = TestUsers.NewApp();
        var client = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);

        var tooLong = await client.PostAsJsonAsync("/api/profile/password",
            new { current = TestUsers.AdminPassword, @new = new string('x', Toper.AgentTeamOffice.Web.Admin.AdminEndpoints.MaxPasswordLength + 1) });

        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
    }

    [Fact]
    public async Task Plugin_account_can_list_and_revoke_own_keys()
    {
        using var app = TestUsers.NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var client = await TestUsers.LoggedInPluginClientAsync(app, id);

        var list = await client.GetAsync("/api/profile/keys");
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        var item = Assert.Single((await list.Content.ReadFromJsonAsync<JsonElement>()).EnumerateArray());

        var revoke = await client.DeleteAsync($"/api/profile/keys/{item.GetProperty("id").GetInt32()}");
        Assert.Equal(HttpStatusCode.NoContent, revoke.StatusCode);
    }

    [Fact]
    public async Task Plugin_account_cannot_create_keys_change_password_or_get_hook_config()
    {
        using var app = TestUsers.NewApp();
        var id = await TestUsers.AddPluginUserAsync(app, "anna");
        var (_, key) = await TestUsers.AddKeyAsync(app, id);
        var client = await TestUsers.LoggedInPluginClientAsync(app, id);

        var create = await client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" });
        var password = await client.PostAsJsonAsync("/api/profile/password", new { current = "cokolwiek", @new = "NoweHaslo123!" });
        var hookConfig = await client.PostAsJsonAsync("/api/profile/hook-config", new { os = "windows", key });

        Assert.Equal(HttpStatusCode.Forbidden, create.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, password.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, hookConfig.StatusCode);
    }
}
