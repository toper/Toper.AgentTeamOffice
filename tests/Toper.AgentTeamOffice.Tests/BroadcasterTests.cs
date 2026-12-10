using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class BroadcasterTests
{
    private static readonly DateTimeOffset T = new(2026, 12, 10, 10, 0, 0, TimeSpan.Zero);

    private static SessionView Session(string state) => new("1:s", 1, "s", "app", null, null, state, T);
    private static SubagentView Sub(string state) => new("1:s:a", "1:s", 1, "a", null, state, T);

    [Fact]
    public void Coalesces_updates_for_same_key()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SessionUpdated(Session(ActorState.Thinking)),
            new SessionUpdated(Session(ActorState.Library)),
            new SessionUpdated(Session(ActorState.Computer)),
        ]);

        var only = Assert.IsType<SessionUpdated>(Assert.Single(result));
        Assert.Equal(ActorState.Computer, only.Session.State);
    }

    [Fact]
    public void Removed_supersedes_updated()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SessionUpdated(Session(ActorState.Thinking)),
            new SessionRemoved("1:s"),
        ]);

        var only = Assert.IsType<SessionRemoved>(Assert.Single(result));
        Assert.Equal("1:s", only.Key);
    }

    [Fact]
    public void Session_updates_precede_subagent_updates_and_subagent_removals_precede_session_removals()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SubagentUpdated(Sub(ActorState.Thinking)),
            new SessionRemoved("2:x"),
            new SubagentRemoved("2:x:b"),
            new SessionUpdated(Session(ActorState.Thinking)),
        ]);

        Assert.Equal(
            ["sessionUpdated", "subagentUpdated", "subagentRemoved", "sessionRemoved"],
            result.Select(d => d.Kind).ToArray());
    }
}
