using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>The office character a user chooses in the profile (or an admin sets).</summary>
public class CharacterTests
{
    private const string Login = "ala";
    private const string Password = "Haslo12345!";

    private static async Task<(TestApp App, int UserId, HttpClient User)> SetupAsync(int? desk = 1)
    {
        var app = TestUsers.NewApp();
        _ = app.Server;
        var id = await TestUsers.AddUserAsync(app, Login, Password, desk: desk);
        if (desk is not null) await app.Services.GetRequiredService<UserDirectory>().ReloadAsync();
        return (app, id, await TestUsers.LoggedInClientAsync(app, Login, Password));
    }

    private static async Task<string?> MeCharacterAsync(HttpClient client)
    {
        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me");
        var value = me.GetProperty("character");
        return value.ValueKind == JsonValueKind.Null ? null : value.GetString();
    }

    [Fact]
    public async Task User_chooses_character_and_it_reaches_the_office()
    {
        var (app, id, user) = await SetupAsync();
        using var _a = app;
        using var _u = user;
        Assert.Null(await MeCharacterAsync(user));

        var response = await user.PutAsJsonAsync("/api/profile/character", new { character = "anna" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal("anna", await MeCharacterAsync(user));
        Assert.Equal("anna", app.Services.GetRequiredService<UserDirectory>().Find(id)!.Character);
    }

    [Fact]
    public async Task Empty_or_null_character_goes_back_to_default()
    {
        var (app, _, user) = await SetupAsync();
        using var _a = app;
        using var _u = user;
        await user.PutAsJsonAsync("/api/profile/character", new { character = "anna" });

        Assert.Equal(HttpStatusCode.NoContent, (await user.PutAsJsonAsync("/api/profile/character", new { character = (string?)null })).StatusCode);
        Assert.Null(await MeCharacterAsync(user));
        await user.PutAsJsonAsync("/api/profile/character", new { character = "anna" });
        Assert.Equal(HttpStatusCode.NoContent, (await user.PutAsJsonAsync("/api/profile/character", new { character = "" })).StatusCode);
        Assert.Null(await MeCharacterAsync(user));
    }

    [Theory]
    [InlineData("Anna")]
    [InlineData("anna kowalska")]
    [InlineData("anna!")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")] // 33 characters
    public async Task Malformed_character_id_is_rejected(string character)
    {
        var (app, _, user) = await SetupAsync();
        using var _a = app;
        using var _u = user;

        var response = await user.PutAsJsonAsync("/api/profile/character", new { character });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Null(await MeCharacterAsync(user));
    }

    [Fact]
    public async Task Plugin_account_may_choose_its_character()
    {
        using var app = TestUsers.NewApp();
        _ = app.Server;
        var id = await TestUsers.AddPluginUserAsync(app, "Jan Plugin", desk: 2);
        using var client = await TestUsers.LoggedInPluginClientAsync(app, id);

        var response = await client.PutAsJsonAsync("/api/profile/character", new { character = "tomasz" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal("tomasz", await MeCharacterAsync(client));
    }

    [Fact]
    public async Task Admin_sets_character_of_another_user_and_sees_it_in_the_list()
    {
        var (app, id, user) = await SetupAsync();
        using var _a = app;
        using var _u = user;
        using var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);

        var response = await admin.PutAsJsonAsync($"/api/admin/users/{id}/character", new { character = "marek" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal("marek", await MeCharacterAsync(user));
        var users = await admin.GetFromJsonAsync<JsonElement>("/api/admin/users");
        var row = users.EnumerateArray().Single(u => u.GetProperty("id").GetInt32() == id);
        Assert.Equal("marek", row.GetProperty("character").GetString());
        Assert.Equal(HttpStatusCode.NotFound,
            (await admin.PutAsJsonAsync("/api/admin/users/9999/character", new { character = "marek" })).StatusCode);
    }

    [Fact]
    public async Task Non_admin_cannot_set_someone_elses_character()
    {
        var (app, id, user) = await SetupAsync();
        using var _a = app;
        using var _u = user;

        var response = await user.PutAsJsonAsync($"/api/admin/users/{id}/character", new { character = "marek" });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}
