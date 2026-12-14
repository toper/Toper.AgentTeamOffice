using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.Time.Testing;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class ChatLogTests
{
    private static ChatLog NewLog(out FakeTimeProvider time)
    {
        time = new FakeTimeProvider(DateTimeOffset.UtcNow);
        return new ChatLog(time);
    }

    [Fact]
    public void Keeps_only_the_last_messages()
    {
        var log = NewLog(out var time);
        for (var i = 0; i < ChatLog.Capacity + 5; i++)
        {
            Assert.NotNull(log.TryAdd("a", "Ala", "#fff", false, $"m{i}", out _));
            time.Advance(ChatLog.MinInterval);
        }

        var recent = log.Recent();
        Assert.Equal(ChatLog.Capacity, recent.Count);
        Assert.Equal("m5", recent[0].Text);
        Assert.Equal($"m{ChatLog.Capacity + 4}", recent[^1].Text);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \n\t ")]
    public void Rejects_empty_text(string? text)
    {
        var log = NewLog(out _);
        Assert.Null(log.TryAdd("a", "Ala", "#fff", false, text, out var error));
        Assert.Equal("Wiadomość jest pusta.", error);
        Assert.Empty(log.Recent());
    }

    [Fact]
    public void Limits_how_often_one_sender_writes()
    {
        var log = NewLog(out var time);
        Assert.NotNull(log.TryAdd("a", "Ala", "#fff", false, "1", out _));
        Assert.Null(log.TryAdd("a", "Ala", "#fff", false, "2", out var error));
        Assert.NotNull(error);
        Assert.NotNull(log.TryAdd("b", "Ola", "#fff", false, "3", out _)); // other sender is not limited

        time.Advance(ChatLog.MinInterval);
        Assert.NotNull(log.TryAdd("a", "Ala", "#fff", false, "4", out _));
    }

    [Fact]
    public void Cleans_text_and_cuts_it_to_the_limit()
    {
        Assert.Equal("a b c", ChatLog.Clean("  a\nb\u0007\tc  ", 100));
        Assert.Equal(ChatLog.MaxTextLength, ChatLog.Clean(new string('x', 2000), ChatLog.MaxTextLength).Length);
        // A surrogate pair is never split by the cut.
        Assert.Equal("ab", ChatLog.Clean("ab😀", 3));
        Assert.Equal("", ChatLog.CleanNick("   "));
        Assert.Equal(ChatLog.MaxNickLength, ChatLog.CleanNick(new string('n', 50)).Length);
    }
}

public class ChatHubTests
{
    private const string UserLogin = "ala";
    private const string UserPassword = "Haslo123!";
    private const string ViewerLogin = "podglad";
    private const string ViewerPassword = "oglad";

    private static TestApp NewApp() => new(new Dictionary<string, string?>
    {
        ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
        ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
        ["ATO_VIEWER_LOGIN"] = ViewerLogin,
        ["ATO_VIEWER_PASSWORD"] = ViewerPassword,
    });

    private static async Task<string> CookieAsync(TestApp app, string login, string password)
    {
        using var client = app.CreateHttpsClient();
        var response = await client.PostAsJsonAsync("/api/auth/login", new { login, password });
        response.EnsureSuccessStatusCode();
        return string.Join("; ", response.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]));
    }

    private static HubConnection Connect(TestApp app, string cookie) =>
        new HubConnectionBuilder()
            .WithUrl(app.Server.BaseAddress + "hubs/office", o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
                o.Headers["Cookie"] = cookie;
            })
            .Build();

    private static Channel<JsonElement> Listen(HubConnection connection, string method)
    {
        var channel = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>(method, payload => channel.Writer.TryWrite(payload));
        return channel;
    }

    private static async Task<JsonElement> NextAsync(Channel<JsonElement> channel)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        return await channel.Reader.ReadAsync(cts.Token);
    }

    [Fact]
    public async Task Message_from_user_reaches_every_viewer_and_later_history()
    {
        using var app = NewApp();
        var userId = await TestUsers.AddUserAsync(app, UserLogin, UserPassword);
        var userCookie = await CookieAsync(app, UserLogin, UserPassword);
        var viewerCookie = await CookieAsync(app, ViewerLogin, ViewerPassword);

        await using var sender = Connect(app, userCookie);
        await using var watcher = Connect(app, viewerCookie);
        var received = Listen(watcher, "chatMessage");
        var firstHistory = Listen(watcher, "chatHistory");
        await sender.StartAsync();
        await watcher.StartAsync();
        Assert.Equal(0, (await NextAsync(firstHistory)).GetArrayLength());

        await sender.InvokeAsync("SendChat", "  Cześć wszystkim!  ", (string?)null);
        var message = await NextAsync(received);

        Assert.Equal("Cześć wszystkim!", message.GetProperty("text").GetString());
        Assert.False(message.GetProperty("guest").GetBoolean());
        using var userClient = await TestUsers.LoggedInClientAsync(app, UserLogin, UserPassword);
        var me = await userClient.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.Equal(userId, me.GetProperty("id").GetInt32());
        Assert.Equal(me.GetProperty("displayName").GetString(), message.GetProperty("author").GetString());

        // A new viewer gets the message in the history.
        await using var late = Connect(app, viewerCookie);
        var history = Listen(late, "chatHistory");
        await late.StartAsync();
        var items = await NextAsync(history);
        Assert.Equal("Cześć wszystkim!", Assert.Single(items.EnumerateArray()).GetProperty("text").GetString());
    }

    [Fact]
    public async Task Viewer_writes_under_nickname_as_guest()
    {
        using var app = NewApp();
        var cookie = await CookieAsync(app, ViewerLogin, ViewerPassword);
        await using var connection = Connect(app, cookie);
        var received = Listen(connection, "chatMessage");
        await connection.StartAsync();

        await connection.InvokeAsync("SendChat", "Fajne biuro", "Kasia");
        var message = await NextAsync(received);

        Assert.Equal("Kasia", message.GetProperty("author").GetString());
        Assert.True(message.GetProperty("guest").GetBoolean());
        Assert.Equal("#8A8F98", message.GetProperty("color").GetString());
    }

    [Fact]
    public async Task Viewer_without_nickname_is_shown_as_Podglad()
    {
        using var app = NewApp();
        var cookie = await CookieAsync(app, ViewerLogin, ViewerPassword);
        await using var connection = Connect(app, cookie);
        var received = Listen(connection, "chatMessage");
        await connection.StartAsync();

        await connection.InvokeAsync("SendChat", "hej", "   ");

        Assert.Equal("Podgląd", (await NextAsync(received)).GetProperty("author").GetString());
    }

    [Fact]
    public async Task Empty_and_too_fast_messages_are_rejected_with_reason()
    {
        using var app = NewApp();
        await TestUsers.AddUserAsync(app, UserLogin, UserPassword);
        var cookie = await CookieAsync(app, UserLogin, UserPassword);
        await using var connection = Connect(app, cookie);
        await connection.StartAsync();

        var empty = await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync("SendChat", "  ", (string?)null));
        Assert.Contains("pusta", empty.Message);

        await connection.InvokeAsync("SendChat", "pierwsza", (string?)null);
        var fast = await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync("SendChat", "druga", (string?)null));
        Assert.Contains("Za szybko", fast.Message);

        app.Time.Advance(ChatLog.MinInterval);
        await connection.InvokeAsync("SendChat", "trzecia", (string?)null);
    }
}
