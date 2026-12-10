using System.Net;

namespace Toper.AgentTeamOffice.Tests;

public class HealthTests
{
    [Fact]
    public async Task Healthz_returns_200()
    {
        using var app = new TestApp();
        using var client = app.CreateHttpsClient();

        var response = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
