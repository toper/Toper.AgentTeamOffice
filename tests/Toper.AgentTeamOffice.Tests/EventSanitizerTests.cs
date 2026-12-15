using Toper.AgentTeamOffice.Web.Ingest;

namespace Toper.AgentTeamOffice.Tests;

public class EventSanitizerTests
{
    private static HookEventDto Dto(string? ev = "PreToolUse", string? session = "s1", string? tool = null) =>
        new(1, ev, session, null, null, tool, null, null, null);

    [Fact]
    public void Strips_control_chars_and_trims()
    {
        var e = EventSanitizer.Sanitize(Dto(tool: "  Ti\u0007tle\r\nline\t "));

        Assert.NotNull(e);
        Assert.Equal("Titleline", e.Tool);
    }

    [Fact]
    public void Truncates_to_120()
    {
        var e = EventSanitizer.Sanitize(Dto(tool: new string('x', 500)));

        Assert.Equal(120, e!.Tool!.Length);
    }

    [Fact]
    public void Truncates_session_and_agent_id_to_100()
    {
        var dto = Dto(session: new string('s', 300)) with { AgentId = new string('a', 300) };

        var e = EventSanitizer.Sanitize(dto);

        Assert.Equal(100, e!.SessionId.Length);
        Assert.Equal(100, e.AgentId!.Length);
    }

    [Fact]
    public void Keeps_polish_characters()
    {
        var e = EventSanitizer.Sanitize(Dto(tool: "Zażółć gęślą jaźń"));

        Assert.Equal("Zażółć gęślą jaźń", e!.Tool);
    }

    [Fact]
    public void Empty_after_cleaning_becomes_null()
    {
        var e = EventSanitizer.Sanitize(Dto(tool: " \t\n "));

        Assert.Null(e!.Tool);
    }

    [Theory]
    [InlineData(null, "s1")]
    [InlineData("PreToolUse", null)]
    [InlineData("PreToolUse", "  ")]
    [InlineData("", "s1")]
    public void Missing_event_or_session_id_returns_null(string? ev, string? session)
    {
        Assert.Null(EventSanitizer.Sanitize(Dto(ev, session)));
    }

    [Fact]
    public void Missing_session_id_returns_null() =>
        Assert.Null(EventSanitizer.Sanitize(Dto(session: null)));

    [Theory]
    [InlineData("s:1", null)]
    [InlineData("s1", "a:1")]
    public void Rejects_colon_in_session_or_agent_id(string session, string? agentId)
    {
        Assert.Null(EventSanitizer.Sanitize(Dto(session: session) with { AgentId = agentId }));
    }
}
