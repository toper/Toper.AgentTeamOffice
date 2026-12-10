using System.Net;
using Microsoft.Extensions.Time.Testing;
using Toper.AgentTeamOffice.Web.Auth;

namespace Toper.AgentTeamOffice.Tests;

public class FailedAuthLimiterTests
{
    private static readonly IPAddress Ip = IPAddress.Parse("203.0.113.7");

    [Fact]
    public void Thirty_first_failed_auth_is_rejected_and_ip_is_blocked()
    {
        var limiter = new FailedAuthLimiter(new FakeTimeProvider(DateTimeOffset.UtcNow));

        for (var i = 0; i < 30; i++) Assert.True(limiter.TryConsumeFailedAuth(Ip));

        Assert.True(limiter.IsBlocked(Ip.ToString()));
        Assert.False(limiter.TryConsumeFailedAuth(Ip));
    }

    [Fact]
    public void Expired_windows_are_evicted()
    {
        var time = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var limiter = new FailedAuthLimiter(time);
        for (var i = 1; i <= 100; i++) limiter.TryConsumeFailedAuth(IPAddress.Parse($"198.51.100.{i}"));
        Assert.Equal(100, limiter.TrackedCount);

        time.Advance(TimeSpan.FromMinutes(2));
        limiter.TryConsumeFailedAuth(Ip);

        Assert.Equal(1, limiter.TrackedCount);
        Assert.False(limiter.IsBlocked("198.51.100.1"));
    }
}
