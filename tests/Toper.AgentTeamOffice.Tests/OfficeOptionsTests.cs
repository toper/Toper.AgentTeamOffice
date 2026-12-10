using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Toper.AgentTeamOffice.Web;

namespace Toper.AgentTeamOffice.Tests;

public class OfficeOptionsTests
{
    [Fact]
    public void TestApp_overrides_reach_the_OfficeOptions_singleton()
    {
        using var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_DESK_COUNT"] = "7",
            ["ATO_KNOWN_PROXIES"] = "10.0.0.1, 10.0.0.2",
        });

        var options = app.Services.GetRequiredService<OfficeOptions>();

        Assert.Equal(7, options.DeskCount);
        Assert.Equal(["10.0.0.1", "10.0.0.2"], options.KnownProxies);
        Assert.Equal(app.DataDir, options.DataDir);
    }

    [Fact]
    public void Defaults_apply_when_keys_are_missing()
    {
        var options = OfficeOptions.FromConfiguration(new ConfigurationBuilder().Build());

        Assert.Equal(12, options.DeskCount);
        Assert.Equal(10, options.ActiveTimeoutMinutes);
        Assert.Equal(30, options.IdleTimeoutMinutes);
        Assert.Equal(10, options.SubagentTimeoutMinutes);
        Assert.Equal(20, options.IngestPerKeyPerSecond);
        Assert.Equal("/data", options.DataDir);
        Assert.Empty(options.KnownProxies);
        Assert.Null(options.AdminLogin);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void EnrollCode_blank_is_null(string? value)
    {
        static string? EnrollCode(string? v) => OfficeOptions.FromConfiguration(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ATO_ENROLL_CODE"] = v }).Build()).EnrollCode;

        Assert.Null(EnrollCode(value));
        var code = Guid.NewGuid().ToString("N");
        Assert.Equal(code, EnrollCode(code));
    }

    [Fact]
    public void Viewer_requires_both_values()
    {
        static (OfficeOptions Options, ListLogger Logger) Build(string? login, string? password)
        {
            var logger = new ListLogger();
            var options = OfficeOptions.FromConfiguration(new ConfigurationBuilder()
                .AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ATO_VIEWER_LOGIN"] = login,
                    ["ATO_VIEWER_PASSWORD"] = password,
                }).Build(), logger);
            return (options, logger);
        }
        var (login, password) = (Guid.NewGuid().ToString("N")[..8], Guid.NewGuid().ToString("N")[..4]);

        var both = Build(login, password);
        Assert.True(both.Options.ViewerEnabled);
        Assert.Equal(login, both.Options.ViewerLogin);
        Assert.Equal(password, both.Options.ViewerPassword);
        Assert.Empty(both.Logger.Warnings);

        var none = Build(null, "  ");
        Assert.False(none.Options.ViewerEnabled);
        Assert.Null(none.Options.ViewerPassword);
        Assert.Empty(none.Logger.Warnings);

        foreach (var (l, p) in new[] { (login, (string?)null), (null, password) })
        {
            var one = Build(l, p);
            Assert.False(one.Options.ViewerEnabled);
            Assert.Contains(one.Logger.Warnings, w => w.Contains("ATO_VIEWER_LOGIN") && w.Contains("ATO_VIEWER_PASSWORD"));
            Assert.DoesNotContain(one.Logger.Warnings, w => w.Contains(login) || w.Contains(password));
        }
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-5")]
    public void Non_positive_numbers_fall_back_to_defaults_with_a_warning(string value)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ATO_DESK_COUNT"] = value,
            ["ATO_ACTIVE_TIMEOUT_MINUTES"] = value,
            ["ATO_IDLE_TIMEOUT_MINUTES"] = value,
            ["ATO_SUBAGENT_TIMEOUT_MINUTES"] = value,
            ["ATO_INGEST_PER_KEY_PER_SECOND"] = value,
        }).Build();
        var logger = new ListLogger();

        var options = OfficeOptions.FromConfiguration(config, logger);

        Assert.Equal(12, options.DeskCount);
        Assert.Equal(10, options.ActiveTimeoutMinutes);
        Assert.Equal(30, options.IdleTimeoutMinutes);
        Assert.Equal(10, options.SubagentTimeoutMinutes);
        Assert.Equal(20, options.IngestPerKeyPerSecond);
        Assert.Equal(5, logger.Warnings.Count);
        Assert.Contains(logger.Warnings, w => w.Contains("ATO_INGEST_PER_KEY_PER_SECOND"));
    }

    [Fact]
    public async Task Zero_ingest_rate_does_not_break_ingest()
    {
        using var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_INGEST_PER_KEY_PER_SECOND"] = "0",
        });
        var (_, key) = await app.Services.GetRequiredService<Toper.AgentTeamOffice.Web.Auth.ApiKeyService>()
            .CreateAsync(TestUsers.AdminId(app), "laptop");
        var client = app.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", key);

        var response = await client.PostAsync("/api/v1/events", new StringContent(
            """{"protocol":1,"event":"SessionStart","sessionId":"s1"}""", System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(System.Net.HttpStatusCode.Accepted, response.StatusCode);
    }

    private sealed class ListLogger : ILogger
    {
        public List<string> Warnings { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (logLevel == LogLevel.Warning) Warnings.Add(formatter(state, exception));
        }
    }
}
