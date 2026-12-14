using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>The shared view-only account from ATO_VIEWER_LOGIN / ATO_VIEWER_PASSWORD.</summary>
public class ViewerTests
{
    private static string NewLogin() => "podglad-" + Guid.NewGuid().ToString("N")[..8];

    // Four characters on purpose: the viewer password has no minimum length.
    private static string NewPassword() => Guid.NewGuid().ToString("N")[..4];

    private static TestApp NewApp(string? login, string? password, string? dataDir = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_VIEWER_LOGIN"] = login,
            ["ATO_VIEWER_PASSWORD"] = password,
        };
        if (dataDir is not null) settings["ATO_DATA_DIR"] = dataDir;
        return new TestApp(settings);
    }

    private static Task<HttpResponseMessage> Login(HttpClient c, string login, string password) =>
        c.PostAsJsonAsync("/api/auth/login", new { login, password });

    private static string CookieOf(HttpResponseMessage response) =>
        string.Join("; ", response.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));

    [Fact]
    public async Task Viewer_logs_in_and_sees_office()
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var app = NewApp(login, password);
        var client = app.CreateHttpsClient();

        // The login is matched case-insensitively.
        var response = await Login(client, login.ToUpperInvariant(), password);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.True(me.GetProperty("isViewer").GetBoolean());
        Assert.Equal(0, me.GetProperty("id").GetInt32());
        Assert.Equal("Podgląd", me.GetProperty("displayName").GetString());
        Assert.Equal("#8A8F98", me.GetProperty("color").GetString());
        Assert.Equal(JsonValueKind.Null, me.GetProperty("desk").ValueKind);
        Assert.False(me.GetProperty("isAdmin").GetBoolean());
        Assert.False(me.GetProperty("isPluginAccount").GetBoolean());

        await using var connection = new HubConnectionBuilder()
            .WithUrl(app.Server.BaseAddress + "hubs/office", o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
                o.Headers["Cookie"] = CookieOf(response);
            })
            .Build();
        var snapshots = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>("snapshot", payload => snapshots.Writer.TryWrite(payload));
        await connection.StartAsync();

        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        JsonElement snapshot;
        while (!snapshots.Reader.TryRead(out snapshot))
        {
            app.Time.Advance(TimeSpan.FromMilliseconds(100));
            await Task.Delay(20, cts.Token);
        }
        Assert.Equal(DeskPlan.MinDesks, snapshot.GetProperty("deskCount").GetInt32());
    }

    [Fact]
    public async Task Viewer_gets_403_not_500_everywhere()
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var app = NewApp(login, password);
        var client = app.CreateHttpsClient();
        Assert.Equal(HttpStatusCode.NoContent, (await Login(client, login, password)).StatusCode);

        var requests = new Func<Task<HttpResponseMessage>>[]
        {
            () => client.GetAsync("/api/profile/keys"),
            () => client.PostAsJsonAsync("/api/profile/keys", new { name = "laptop" }),
            () => client.DeleteAsync("/api/profile/keys/1"),
            () => client.PostAsJsonAsync("/api/profile/password", new { current = password, @new = "NoweHaslo123!" }),
            () => client.PostAsJsonAsync("/api/profile/hook-config", new { os = "windows", key = "x" }),
            () => client.GetAsync("/hooks/ato-hook.ps1"),
            () => client.GetAsync("/api/admin/users"),
            () => client.PutAsJsonAsync("/api/admin/users/1",
                new { displayName = "X", color = "#112233", desk = (int?)null, isAdmin = false, isActive = false }),
        };
        foreach (var request in requests)
        {
            var response = await request();
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
    }

    [Fact]
    public async Task Viewer_wrong_password_returns_401_and_counts_to_login_limit()
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var app = NewApp(login, password);
        var client = app.CreateHttpsClient();

        for (var i = 0; i < 10; i++)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, login, password + "x")).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(client, login, password)).StatusCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Viewer_disabled_when_one_value_missing(bool loginOnly)
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var app = loginOnly ? NewApp(login, null) : NewApp(null, password);
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, login, password)).StatusCode);
    }

    [Fact]
    public async Task Changing_viewer_config_invalidates_session()
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var first = NewApp(login, password);
        var response = await Login(first.CreateHttpsClient(), login, password);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var cookie = CookieOf(response);

        static async Task<HttpStatusCode> MeStatus(TestApp app, string cookie)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
            request.Headers.Add("Cookie", cookie);
            return (await app.CreateHttpsClient().SendAsync(request)).StatusCode;
        }

        // Control: the same configuration on the same data dir (shared cookie keys) accepts the cookie.
        using (var same = NewApp(login, password, first.DataDir))
        {
            Assert.Equal(HttpStatusCode.OK, await MeStatus(same, cookie));
        }

        using var otherPassword = NewApp(login, NewPassword(), first.DataDir);
        Assert.Equal(HttpStatusCode.Unauthorized, await MeStatus(otherPassword, cookie));

        using var disabled = NewApp(null, null, first.DataDir);
        Assert.Equal(HttpStatusCode.Unauthorized, await MeStatus(disabled, cookie));
    }

    [Fact]
    public async Task Viewer_login_does_not_shadow_db_user_with_other_login()
    {
        var (login, password) = (NewLogin(), NewPassword());
        using var app = NewApp(login, password);
        const string userPassword = "Haslo12345!";
        var userId = await TestUsers.AddUserAsync(app, "ala", userPassword);
        var client = app.CreateHttpsClient();

        Assert.Equal(HttpStatusCode.NoContent, (await Login(client, "ala", userPassword)).StatusCode);

        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.Equal(userId, me.GetProperty("id").GetInt32());
        Assert.False(me.GetProperty("isViewer").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/profile/keys")).StatusCode);
    }
}
