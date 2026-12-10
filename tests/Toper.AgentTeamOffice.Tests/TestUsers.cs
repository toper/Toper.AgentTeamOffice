using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

internal static class TestUsers
{
    public const string AdminLogin = "admin";
    public const string AdminPassword = "Haslo1234!";

    public static TestApp NewApp() => new(new Dictionary<string, string?>
    {
        ["ATO_ADMIN_LOGIN"] = AdminLogin,
        ["ATO_ADMIN_PASSWORD"] = AdminPassword,
    });

    public static async Task<int> AddUserAsync(TestApp app, string login, string password, bool isActive = true, int? desk = null)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>();
        var user = new User { Login = login, DisplayName = login, IsActive = isActive, Desk = desk, CreatedAt = app.Time.GetUtcNow() };
        user.PasswordHash = hasher.HashPassword(user, password);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user.Id;
    }

    /// <summary>An account as created by plugin enrollment: generated login, no password hash.</summary>
    public static async Task<int> AddPluginUserAsync(TestApp app, string displayName, int? desk = null)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = new User
        {
            Login = "plugin-" + Guid.NewGuid().ToString("N")[..12],
            DisplayName = displayName,
            PasswordHash = "",
            IsPluginAccount = true,
            Desk = desk,
            CreatedAt = app.Time.GetUtcNow(),
        };
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user.Id;
    }

    /// <summary>Creates an API key for <paramref name="userId"/>; returns its id and plaintext.</summary>
    public static async Task<(int Id, string Key)> AddKeyAsync(TestApp app, int userId, string name = "laptop")
    {
        var (entity, plaintext) = await app.Services.GetRequiredService<ApiKeyService>().CreateAsync(userId, name);
        return (entity.Id, plaintext);
    }

    /// <summary>Client sending <paramref name="key"/> as the bearer token.</summary>
    public static HttpClient BearerClient(TestApp app, string key)
    {
        var client = app.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        return client;
    }

    /// <summary>Token of a fresh one-time login link issued for the owner of <paramref name="key"/>.</summary>
    public static async Task<string> LoginLinkTokenAsync(TestApp app, string key)
    {
        var response = await BearerClient(app, key).PostAsync("/api/v1/login-link", null);
        response.EnsureSuccessStatusCode();
        var url = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("url").GetString()!;
        return url[(url.IndexOf('#') + 1)..];
    }

    /// <summary>Cookie client of a plugin account, signed in through a one-time login link.</summary>
    public static async Task<HttpClient> LoggedInPluginClientAsync(TestApp app, int userId)
    {
        var (_, key) = await AddKeyAsync(app, userId);
        var token = await LoginLinkTokenAsync(app, key);
        var client = app.CreateHttpsClient();
        var response = await client.PostAsJsonAsync("/api/auth/login-link", new { token });
        response.EnsureSuccessStatusCode();
        return client;
    }

    public static async Task AssignDeskAsync(TestApp app, int userId, int desk)
    {
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.Users.FindAsync(userId))!.Desk = desk;
            await db.SaveChangesAsync();
        }
        await app.Services.GetRequiredService<UserDirectory>().ReloadAsync();
    }

    public static int AdminId(TestApp app)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return db.Users.Single(u => u.Login == AdminLogin).Id;
    }

    public static async Task<HttpClient> LoggedInClientAsync(TestApp app, string login, string password)
    {
        var client = app.CreateHttpsClient();
        var response = await client.PostAsJsonAsync("/api/auth/login", new { login, password });
        response.EnsureSuccessStatusCode();
        return client;
    }
}
