using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>Password change, password reset and deactivation end existing cookie sessions.</summary>
public class SecurityStampTests
{
    private const string Pass = "Haslo12345!";

    private static async Task<(TestApp App, HttpClient Admin)> SetupAsync()
    {
        var app = TestUsers.NewApp();
        var admin = await TestUsers.LoggedInClientAsync(app, TestUsers.AdminLogin, TestUsers.AdminPassword);
        return (app, admin);
    }

    private static async Task<int> CreateUserAsync(HttpClient admin, string login)
    {
        var response = await admin.PostAsJsonAsync("/api/admin/users",
            new { login, displayName = login, password = Pass, color = "#112233", desk = (int?)null, isAdmin = false });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    private static async Task<HttpStatusCode> MeAsync(HttpClient client) =>
        (await client.GetAsync("/api/auth/me")).StatusCode;

    [Fact]
    public async Task Admin_password_reset_ends_existing_sessions_of_the_user()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateUserAsync(admin, "ala");
        var ala = await TestUsers.LoggedInClientAsync(app, "ala", Pass);
        Assert.Equal(HttpStatusCode.OK, await MeAsync(ala));

        Assert.Equal(HttpStatusCode.NoContent,
            (await admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "NoweHaslo12345" })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, await MeAsync(ala));
        var fresh = await TestUsers.LoggedInClientAsync(app, "ala", "NoweHaslo12345");
        Assert.Equal(HttpStatusCode.OK, await MeAsync(fresh));
    }

    [Fact]
    public async Task Own_password_change_keeps_current_session_and_ends_the_others()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        await CreateUserAsync(admin, "ala");
        var current = await TestUsers.LoggedInClientAsync(app, "ala", Pass);
        var other = await TestUsers.LoggedInClientAsync(app, "ala", Pass);

        var change = await current.PostAsJsonAsync("/api/profile/password", new { current = Pass, @new = "NoweHaslo12345" });
        Assert.Equal(HttpStatusCode.NoContent, change.StatusCode);

        Assert.Equal(HttpStatusCode.OK, await MeAsync(current));
        Assert.Equal(HttpStatusCode.Unauthorized, await MeAsync(other));
    }

    [Fact]
    public async Task Deactivation_ends_sessions_even_after_reactivation()
    {
        var (app, admin) = await SetupAsync();
        using var _a = app;
        var id = await CreateUserAsync(admin, "ala");
        var ala = await TestUsers.LoggedInClientAsync(app, "ala", Pass);
        var update = new { displayName = "ala", color = "#112233", desk = (int?)null, isAdmin = false, isActive = false };

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/admin/users/{id}", update)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await admin.PutAsJsonAsync($"/api/admin/users/{id}", update with { isActive = true })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, await MeAsync(ala));
    }

    [Fact]
    public async Task Upgrade_migration_gives_existing_users_distinct_stamps()
    {
        var dir = Directory.CreateTempSubdirectory("ato-migration-");
        try
        {
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite(AppDbContext.ConnectionString(dir.FullName)).Options;
            await using (var db = new AppDbContext(options))
            {
                await db.GetService<IMigrator>().MigrateAsync("20261210110316_Initial");
                await db.Database.ExecuteSqlRawAsync(
                    """
                    INSERT INTO Users (Login, DisplayName, PasswordHash, Color, Desk, IsAdmin, IsActive, CreatedAt)
                    VALUES ('admin', 'admin', 'x', '#2C7BE5', NULL, 1, 1, '2026-12-10 10:00:00+00:00'),
                           ('jarek', 'jarek', 'x', '#2C7BE5', 1, 0, 1, '2026-12-10 10:00:00+00:00')
                    """);
                await db.Database.MigrateAsync();
            }

            await using (var db = new AppDbContext(options))
            {
                var stamps = await db.Users.Select(u => u.SecurityStamp).ToListAsync();
                Assert.Equal(2, stamps.Count);
                Assert.All(stamps, s => Assert.False(string.IsNullOrWhiteSpace(s)));
                Assert.Equal(2, stamps.Distinct().Count());
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            dir.Delete(recursive: true);
        }
    }
}
