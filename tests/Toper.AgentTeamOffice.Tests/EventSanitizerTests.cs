using Toper.AgentTeamOffice.Web.Ingest;

namespace Toper.AgentTeamOffice.Tests;

public class EventSanitizerTests
{
    private static HookEventDto Dto(string? ev = "PreToolUse", string? session = "s1", string? title = null, string? folder = null) =>
        new(1, ev, session, null, null, null, null, folder, null, title, null, null);

    [Fact]
    public void Strips_control_chars_and_trims()
    {
        var e = EventSanitizer.Sanitize(Dto(title: "  Ti\u0007tle\r\nline\t ", folder: "\u001b[31mapp"));

        Assert.NotNull(e);
        Assert.Equal("Titleline", e.Title);
        Assert.Equal("[31mapp", e.Folder);
    }

    [Fact]
    public void Truncates_to_120()
    {
        var e = EventSanitizer.Sanitize(Dto(title: new string('x', 500)));

        Assert.Equal(120, e!.Title!.Length);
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
        var e = EventSanitizer.Sanitize(Dto(title: "Zażółć gęślą jaźń"));

        Assert.Equal("Zażółć gęślą jaźń", e!.Title);
    }

    [Fact]
    public void Empty_after_cleaning_becomes_null()
    {
        var e = EventSanitizer.Sanitize(Dto(title: " \t\n "));

        Assert.Null(e!.Title);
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

    [Theory]
    [InlineData(@"C:\Projekty\tajne\api\", "api")]
    [InlineData("/home/ala/tajne/proj", "proj")]
    [InlineData("/home/ala/proj//", "proj")]
    [InlineData("proj", "proj")]
    [InlineData(@"\\/", null)]
    public void Folder_is_reduced_to_the_last_path_segment(string folder, string? expected)
    {
        var e = EventSanitizer.Sanitize(Dto(folder: folder));

        Assert.NotNull(e);
        Assert.Equal(expected, e.Folder);
    }
}
