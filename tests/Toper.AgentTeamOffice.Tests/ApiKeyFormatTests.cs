using Toper.AgentTeamOffice.Web.Auth;

namespace Toper.AgentTeamOffice.Tests;

public class ApiKeyFormatTests
{
    [Fact]
    public void Valid_key_yields_its_prefix()
    {
        Assert.True(ApiKeyFormat.TryGetPrefix("ato_ab12cd34_s3cretValue", out var prefix));
        Assert.Equal("ab12cd34", prefix);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("abc")]
    [InlineData("ato__x")]
    [InlineData("ato_ABCDEFGH_x")]
    [InlineData("ato_ab12cd3_x")]
    [InlineData("ato_ab12cd34")]
    [InlineData("ato_ab12cd34_")]
    [InlineData("xyz_ab12cd34_x")]
    public void Malformed_key_is_rejected(string? key) =>
        Assert.False(ApiKeyFormat.TryGetPrefix(key, out _));
}
