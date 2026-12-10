using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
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
}
