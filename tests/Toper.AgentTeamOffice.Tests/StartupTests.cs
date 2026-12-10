using System.Net;
using System.Net.Http.Json;
using Microsoft.Data.Sqlite;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>Startup behaviour across restarts that share one data directory.</summary>
public class StartupTests
{
    private static TestApp AppOn(string dataDir, string adminPassword) => new(new Dictionary<string, string?>
    {
        ["ATO_DATA_DIR"] = dataDir,
        ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
        ["ATO_ADMIN_PASSWORD"] = adminPassword,
    });

    private static void DeleteDir(DirectoryInfo dir)
    {
        SqliteConnection.ClearAllPools();
        try { dir.Delete(recursive: true); } catch (IOException) { }
    }

    [Fact]
    public async Task Login_cookie_survives_a_restart_with_the_same_data_dir()
    {
        var dir = Directory.CreateTempSubdirectory("ato-restart-");
        try
        {
            string cookie;
            using (var first = AppOn(dir.FullName, TestUsers.AdminPassword))
            {
                var login = await first.CreateHttpsClient().PostAsJsonAsync("/api/auth/login",
                    new { login = TestUsers.AdminLogin, password = TestUsers.AdminPassword });
                Assert.Equal(HttpStatusCode.NoContent, login.StatusCode);
                cookie = string.Join("; ", login.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
            }
            Assert.NotEmpty(Directory.GetFiles(Path.Combine(dir.FullName, "dp-keys"), "*.xml"));

            using var second = AppOn(dir.FullName, TestUsers.AdminPassword);
            var client = second.CreateHttpsClient();
            var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
            request.Headers.Add("Cookie", cookie);

            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(request)).StatusCode);
        }
        finally
        {
            DeleteDir(dir);
        }
    }

    [Fact]
    public void Startup_fails_when_the_first_admin_password_is_too_short()
    {
        var dir = Directory.CreateTempSubdirectory("ato-short-");
        try
        {
            using var app = AppOn(dir.FullName, "krotkie12");

            var error = Assert.ThrowsAny<Exception>(() => app.Server);

            Assert.Contains("ATO_ADMIN_PASSWORD", error.ToString());
        }
        finally
        {
            DeleteDir(dir);
        }
    }

    [Fact]
    public async Task Short_admin_password_does_not_block_an_already_seeded_deployment()
    {
        var dir = Directory.CreateTempSubdirectory("ato-seeded-");
        try
        {
            using (var first = AppOn(dir.FullName, TestUsers.AdminPassword)) _ = first.Server;

            using var second = AppOn(dir.FullName, "krotkie12");
            await TestUsers.LoggedInClientAsync(second, TestUsers.AdminLogin, TestUsers.AdminPassword);
        }
        finally
        {
            DeleteDir(dir);
        }
    }
}
