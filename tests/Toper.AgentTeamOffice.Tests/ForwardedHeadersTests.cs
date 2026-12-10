using Microsoft.AspNetCore.Builder;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;

namespace Toper.AgentTeamOffice.Tests;

public class ForwardedHeadersTests
{
    private const string Url = "/api/v1/events";
    private const string ProxyIp = "10.1.2.3";

    private const string ReadEvent =
        """{"protocol":1,"event":"PreToolUse","sessionId":"s1","tool":"Read","folder":"app"}""";

    /// <summary>Sets the connection's remote address (TestServer has none), like a real socket would.</summary>
    private sealed class FakeRemoteIp(string ip) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((ctx, nxt) =>
            {
                ctx.Connection.RemoteIpAddress = IPAddress.Parse(ip);
                return nxt();
            });
            next(app);
        };
    }

    /// <summary>Production host, request over plain http from <paramref name="remoteIp"/>, with a valid key.</summary>
    private static async Task<(TestApp App, HttpClient Client)> SetupAsync(string remoteIp, string? knownProxies)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_KNOWN_PROXIES"] = knownProxies,
        };
        var app = new TestApp(settings, environment: "Production");
        var factory = app.WithWebHostBuilder(b =>
            b.ConfigureServices(s => s.AddSingleton<IStartupFilter>(new FakeRemoteIp(remoteIp))));
        var keys = factory.Services.GetRequiredService<ApiKeyService>();
        var (_, plaintext) = await keys.CreateAsync(TestUsers.AdminId(app), "laptop");
        var client = factory.CreateClient(new() { BaseAddress = new Uri("http://localhost") });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", plaintext);
        return (app, client);
    }

    private static HttpRequestMessage Post(string? forwardedProto)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, Url)
        {
            Content = new StringContent(ReadEvent, Encoding.UTF8, "application/json"),
        };
        request.Headers.Host = "biuro.example.com"; // HSTS skips localhost
        if (forwardedProto is not null) request.Headers.Add("X-Forwarded-Proto", forwardedProto);
        return request;
    }

    [Fact]
    public async Task Ingest_over_http_without_forwarded_proto_returns_400_in_production()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.SendAsync(Post(forwardedProto: null));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("HTTPS wymagany", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Ingest_with_forwarded_proto_https_from_known_proxy_is_accepted()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.SendAsync(Post("https"));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        Assert.True(response.Headers.Contains("Strict-Transport-Security"));
    }

    [Fact]
    public async Task Ingest_with_forwarded_proto_https_from_proxy_in_known_network_is_accepted()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: "192.168.7.20, 10.1.0.0/16");
        using var _a = app;

        var response = await client.SendAsync(Post("https"));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
    }

    [Fact]
    public async Task Forwarded_proto_from_unknown_proxy_is_ignored()
    {
        var (app, client) = await SetupAsync("203.0.113.9", knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.SendAsync(Post("https"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("HTTPS wymagany", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Forwarded_proto_is_ignored_when_no_known_proxies_configured_and_remote_is_not_loopback()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: "");
        using var _a = app;

        var response = await client.SendAsync(Post("https"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("HTTPS wymagany", await response.Content.ReadAsStringAsync());
    }

    private static HttpRequestMessage Login(string? forwardedProto)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = new StringContent("""{"login":"nobody","password":"x"}""", Encoding.UTF8, "application/json"),
        };
        if (forwardedProto is not null) request.Headers.Add("X-Forwarded-Proto", forwardedProto);
        return request;
    }

    [Fact]
    public async Task Login_over_http_returns_400_in_production()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.SendAsync(Login(forwardedProto: null));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("HTTPS wymagany", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Login_with_forwarded_proto_https_from_known_proxy_is_not_rejected_as_http()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.SendAsync(Login("https"));

        Assert.NotEqual(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Hubs_and_hooks_over_http_return_400_in_production()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/hooks/ato-hook.sh")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync("/hubs/office/negotiate", null)).StatusCode);
    }

    [Fact]
    public async Task Healthz_over_http_is_ok_in_production()
    {
        var (app, client) = await SetupAsync(ProxyIp, knownProxies: ProxyIp);
        using var _a = app;

        var response = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public void Invalid_known_proxy_entry_fails_startup_with_its_name()
    {
        using var app = new TestApp(new Dictionary<string, string?> { ["ATO_KNOWN_PROXIES"] = "not-an-ip" }, "Production");

        var ex = Record.Exception(() => app.CreateClient());

        Assert.NotNull(ex);
        Assert.Contains("not-an-ip", ex.ToString());
    }
}
