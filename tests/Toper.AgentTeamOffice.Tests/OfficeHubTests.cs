using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class OfficeHubTests
{
    private const string UserLogin = "ala";
    private const string UserPassword = "Haslo123!";

    private static async Task<(TestApp App, string Cookie, int UserId)> SetupAsync()
    {
        var app = TestUsers.NewApp();
        _ = app.Server;
        var userId = await TestUsers.AddUserAsync(app, UserLogin, UserPassword);
        await TestUsers.AssignDeskAsync(app, userId, 1);
        using var client = app.CreateHttpsClient();
        var response = await System.Net.Http.Json.HttpClientJsonExtensions.PostAsJsonAsync(
            client, "/api/auth/login", new { login = UserLogin, password = UserPassword });
        response.EnsureSuccessStatusCode();
        var cookie = string.Join("; ", response.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
        return (app, cookie, userId);
    }

    private static HubConnection Connect(TestApp app, string? cookie)
    {
        return new HubConnectionBuilder()
            .WithUrl(app.Server.BaseAddress + "hubs/office", o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
                if (cookie is not null) o.Headers["Cookie"] = cookie;
            })
            .Build();
    }

    private static Channel<JsonElement> Listen(HubConnection connection, string method)
    {
        var channel = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>(method, payload => channel.Writer.TryWrite(payload));
        return channel;
    }

    /// <summary>Waits for a message, advancing the fake clock so the broadcaster/expiry timers fire.</summary>
    private static async Task<JsonElement> NextAsync(Channel<JsonElement> channel, TestApp app, TimeSpan step)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (true)
        {
            if (channel.Reader.TryRead(out var item)) return item;
            app.Time.Advance(step);
            await Task.Delay(20, cts.Token);
        }
    }

    private static readonly TimeSpan BroadcastStep = TimeSpan.FromMilliseconds(100);

    private static void Ingest(TestApp app, int userId, string json)
    {
        var e = JsonSerializer.Deserialize<HookEvent>(json, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        var state = app.Services.GetRequiredService<OfficeState>();
        app.Services.GetRequiredService<Web.Ingest.IOfficeSink>()
            .Publish(state.Apply(userId, e, app.Time.GetUtcNow()));
    }

    private const string ReadEvent =
        """{"event":"PreToolUse","sessionId":"s1","tool":"Read","folder":"tajny-klient","branch":"tajna-galaz","title":"tajny tytul"}""";

    [Fact]
    public async Task Anonymous_connection_is_rejected()
    {
        var (app, _, _) = await SetupAsync();
        using var _a = app;
        await using var connection = Connect(app, cookie: null);

        await Assert.ThrowsAnyAsync<HttpRequestException>(() => connection.StartAsync());
    }

    [Fact]
    public async Task Connected_client_receives_snapshot_with_live_session()
    {
        var (app, cookie, userId) = await SetupAsync();
        using var _a = app;
        Ingest(app, userId, ReadEvent);
        await using var connection = Connect(app, cookie);
        var snapshots = Listen(connection, "snapshot");

        await connection.StartAsync();
        var snapshot = await NextAsync(snapshots, app, BroadcastStep);

        Assert.Equal(DeskPlan.MinDesks, snapshot.GetProperty("deskCount").GetInt32());
        Assert.Equal(userId, Assert.Single(snapshot.GetProperty("users").EnumerateArray()).GetProperty("id").GetInt32());
        var session = Assert.Single(snapshot.GetProperty("sessions").EnumerateArray());
        Assert.DoesNotContain("tajn", session.GetRawText());
        Assert.Equal(ActorState.Library, session.GetProperty("state").GetString());
    }

    /// <summary>The whole way of a hook event: the HTTP request, the live delta and a later snapshot.</summary>
    [Fact]
    public async Task Folder_branch_and_title_sent_over_http_never_reach_a_client()
    {
        var (app, cookie, userId) = await SetupAsync();
        using var _a = app;
        var (_, key) = await TestUsers.AddKeyAsync(app, userId);
        using var hook = TestUsers.BearerClient(app, key);
        await using var watching = Connect(app, cookie);
        var updates = Listen(watching, "sessionUpdated");
        await watching.StartAsync();

        using var body = new StringContent(ReadEvent.Replace("{\"event\"", "{\"protocol\":1,\"event\""),
            System.Text.Encoding.UTF8, "application/json");
        var response = await hook.PostAsync("/api/v1/events", body);
        Assert.Equal(System.Net.HttpStatusCode.Accepted, response.StatusCode);
        var update = await NextAsync(updates, app, BroadcastStep);

        await using var joining = Connect(app, cookie);
        var snapshots = Listen(joining, "snapshot");
        await joining.StartAsync();
        var snapshot = await NextAsync(snapshots, app, BroadcastStep);

        Assert.Single(snapshot.GetProperty("sessions").EnumerateArray());
        foreach (var payload in new[] { update, snapshot })
        {
            Assert.DoesNotContain("tajn", payload.GetRawText());
            Assert.DoesNotContain("\"folder\"", payload.GetRawText());
        }
    }

    [Fact]
    public async Task Client_receives_sessionUpdated_after_ingest()
    {
        var (app, cookie, userId) = await SetupAsync();
        using var _a = app;
        await using var connection = Connect(app, cookie);
        var updates = Listen(connection, "sessionUpdated");
        await connection.StartAsync();

        Ingest(app, userId, ReadEvent);
        var payload = await NextAsync(updates, app, BroadcastStep);

        Assert.DoesNotContain("tajn", payload.GetRawText());
        Assert.Equal(ActorState.Library, payload.GetProperty("state").GetString());
        Assert.Equal(userId, payload.GetProperty("userId").GetInt32());
    }

    [Fact]
    public async Task Reconnect_gets_fresh_snapshot()
    {
        var (app, cookie, userId) = await SetupAsync();
        using var _a = app;
        await using var first = Connect(app, cookie);
        await first.StartAsync();
        await first.StopAsync();

        Ingest(app, userId, ReadEvent);
        await using var second = Connect(app, cookie);
        var snapshots = Listen(second, "snapshot");
        await second.StartAsync();
        var snapshot = await NextAsync(snapshots, app, BroadcastStep);

        Assert.Single(snapshot.GetProperty("sessions").EnumerateArray());
    }

    [Fact]
    public async Task Expiry_service_emits_sessionRemoved()
    {
        var (app, cookie, userId) = await SetupAsync();
        using var _a = app;
        await using var connection = Connect(app, cookie);
        var removed = Listen(connection, "sessionRemoved");
        await connection.StartAsync();
        Ingest(app, userId, ReadEvent);

        app.Time.Advance(TimeSpan.FromMinutes(41));
        var payload = await NextAsync(removed, app, TimeSpan.FromSeconds(15));

        Assert.Equal($"{userId}:s1", payload.GetProperty("key").GetString());
    }
}
