using Toper.AgentTeamOffice.Web;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class OfficeStateTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 10, 8, 0, 0, TimeSpan.Zero);

    private readonly OfficeState _state = new(new ToolClassifier(), new OfficeOptions());

    private static HookEvent Ev(string name, string session = "s1", string? agentId = null, string? agentType = null,
        string? tool = null, string? notification = null) =>
        new(name, session, agentId, agentType, tool, notification);

    private SessionView Session(int userId = 1, string session = "s1") =>
        _state.Live().Item1.Single(s => s.Key == $"{userId}:{session}");

    private SubagentView Subagent(string agentId = "a1") => _state.Live().Item2.Single(s => s.AgentId == agentId);

    [Fact]
    public void PreToolUse_Read_puts_session_in_library()
    {
        _state.Apply(1, Ev("SessionStart"), T0);
        var deltas = _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);

        Assert.Equal(ActorState.Library, Session().State);
        var d = Assert.IsType<SessionUpdated>(Assert.Single(deltas));
        Assert.Equal("sessionUpdated", d.Kind);
        Assert.Equal(ActorState.Library, d.Session.State);
    }

    [Fact]
    public void PreToolUse_Bash_puts_session_in_computer()
    {
        _state.Apply(1, Ev("PreToolUse", tool: "Bash"), T0);
        Assert.Equal(ActorState.Computer, Session().State);
    }

    [Fact]
    public void PreToolUse_ignored_tool_keeps_state_and_emits_no_delta()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        var deltas = _state.Apply(1, Ev("PreToolUse", tool: "Agent"), T0.AddSeconds(5));

        Assert.Empty(deltas);
        Assert.Equal(ActorState.Thinking, Session().State);
        Assert.Equal(T0.AddSeconds(5), Session().LastEventAt);
    }

    [Theory]
    [InlineData("PostToolUse")]
    [InlineData("PostToolUseFailure")]
    public void PostToolUse_returns_to_thinking(string name)
    {
        _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);
        _state.Apply(1, Ev(name, tool: "Read"), T0);
        Assert.Equal(ActorState.Thinking, Session().State);
    }

    [Fact]
    public void Tool_event_without_SessionStart_creates_session_lazily()
    {
        var deltas = _state.Apply(7, Ev("PreToolUse", session: "zz", tool: "Edit"), T0);

        var s = Session(7, "zz");
        Assert.Equal("7:zz", s.Key);
        Assert.Equal(ActorState.Computer, s.State);
        Assert.IsType<SessionUpdated>(Assert.Single(deltas));
    }

    [Fact]
    public void SessionStart_sets_idle()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("SessionStart"), T0);

        Assert.Equal(ActorState.Idle, Session().State);
    }

    [Fact]
    public void UserPromptSubmit_sets_thinking()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        Assert.Equal(ActorState.Thinking, Session().State);
    }

    [Fact]
    public void Subagent_tool_event_updates_subagent_not_session()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("SubagentStart", agentId: "a1", agentType: "Explore"), T0);
        var deltas = _state.Apply(1, Ev("PreToolUse", agentId: "a1", tool: "Grep"), T0.AddSeconds(3));

        var sub = Subagent();
        Assert.Equal(ActorState.Library, sub.State);
        Assert.Equal("Explore", sub.AgentType);
        Assert.Equal("1:s1:a1", sub.Key);
        Assert.Equal("1:s1", sub.SessionKey);
        Assert.Equal(ActorState.Thinking, Session().State);
        Assert.Equal(T0.AddSeconds(3), Session().LastEventAt);
        Assert.IsType<SubagentUpdated>(Assert.Single(deltas));
    }

    [Fact]
    public void SubagentStart_without_AgentId_is_ignored()
    {
        var deltas = _state.Apply(1, Ev("SubagentStart"), T0);
        Assert.Empty(deltas);
        Assert.Empty(_state.Live().Item2);
    }

    [Fact]
    public void SubagentStop_removes_subagent_only()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        var deltas = _state.Apply(1, Ev("SubagentStop", agentId: "a1"), T0);

        var removed = Assert.IsType<SubagentRemoved>(Assert.Single(deltas));
        Assert.Equal("1:s1:a1", removed.Key);
        Assert.Empty(_state.Live().Item2);
        Assert.Single(_state.Live().Item1);
    }

    [Theory]
    [InlineData("a1")]
    [InlineData(null)]
    public void SubagentStop_for_unknown_session_does_not_create_one(string? agentId)
    {
        var deltas = _state.Apply(1, Ev("SubagentStop", agentId: agentId), T0);

        Assert.Empty(deltas);
        Assert.Empty(_state.Live().Item1);
    }

    [Fact]
    public void SubagentStop_without_AgentId_produces_no_delta()
    {
        _state.Apply(1, Ev("SessionStart"), T0);

        var deltas = _state.Apply(1, Ev("SubagentStop"), T0.AddMinutes(1));

        Assert.Empty(deltas);
        Assert.Equal(T0, Session().LastEventAt);
    }

    [Fact]
    public void Subagent_event_after_Stop_recreates_subagent_lazily()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1", agentType: "Explore"), T0);
        _state.Apply(1, Ev("Stop"), T0);
        Assert.Empty(_state.Live().Item2);

        _state.Apply(1, Ev("PreToolUse", agentId: "a1", tool: "Bash"), T0.AddSeconds(1));

        Assert.Equal(ActorState.Computer, Subagent().State);
        Assert.Equal(ActorState.Idle, Session().State);
    }

    [Fact]
    public void Stop_sets_idle_and_removes_subagents()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        _state.Apply(1, Ev("SubagentStart", agentId: "a2"), T0);

        var deltas = _state.Apply(1, Ev("Stop"), T0);

        Assert.Equal(ActorState.Idle, Session().State);
        Assert.Empty(_state.Live().Item2);
        Assert.Equal(
            ["subagentRemoved", "subagentRemoved", "sessionUpdated"],
            deltas.Select(d => d.Kind).ToArray());
    }

    [Fact]
    public void Stop_with_AgentId_applies_to_session()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("Stop", agentId: "a1"), T0);
        Assert.Equal(ActorState.Idle, Session().State);
        Assert.Empty(_state.Live().Item2);
    }

    [Fact]
    public void Notification_idle_prompt_sets_idle()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("Notification", notification: "idle_prompt"), T0);
        Assert.Equal(ActorState.Idle, Session().State);
    }

    [Fact]
    public void Notification_other_type_changes_only_LastEventAt()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        var deltas = _state.Apply(1, Ev("Notification", notification: "auth_success"), T0.AddSeconds(1));
        Assert.Empty(deltas);
        Assert.Equal(ActorState.Thinking, Session().State);
    }

    [Fact]
    public void PermissionRequest_sets_waiting()
    {
        _state.Apply(1, Ev("PermissionRequest"), T0);
        Assert.Equal(ActorState.Waiting, Session().State);
    }

    [Fact]
    public void Notification_permission_prompt_sets_waiting()
    {
        _state.Apply(1, Ev("Notification", notification: "permission_prompt"), T0);
        Assert.Equal(ActorState.Waiting, Session().State);
    }

    [Fact]
    public void PermissionRequest_for_subagent_sets_subagent_waiting()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("PermissionRequest", agentId: "a1"), T0);
        Assert.Equal(ActorState.Waiting, Subagent().State);
        Assert.Equal(ActorState.Thinking, Session().State);
    }

    [Fact]
    public void SessionEnd_removes_session_and_subagents()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        var deltas = _state.Apply(1, Ev("SessionEnd"), T0);

        Assert.Equal(["subagentRemoved", "sessionRemoved"], deltas.Select(d => d.Kind).ToArray());
        Assert.Empty(_state.Live().Item1);
        Assert.Empty(_state.Live().Item2);
    }

    [Fact]
    public void SessionEnd_for_unknown_session_does_nothing()
    {
        Assert.Empty(_state.Apply(1, Ev("SessionEnd"), T0));
        Assert.Empty(_state.Live().Item1);
    }

    [Fact]
    public void Unknown_event_touches_only_LastEventAt()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        var deltas = _state.Apply(1, Ev("ConfigChange"), T0.AddSeconds(9));
        Assert.Empty(deltas);
        Assert.Equal(T0.AddSeconds(9), Session().LastEventAt);
    }

    [Fact]
    public void Same_session_id_for_two_users_are_separate_sessions()
    {
        _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);
        _state.Apply(2, Ev("PreToolUse", tool: "Bash"), T0);

        var sessions = _state.Live().Item1;
        Assert.Equal(2, sessions.Count);
        Assert.Equal(ActorState.Library, Session(1).State);
        Assert.Equal(ActorState.Computer, Session(2).State);
    }

    [Theory]
    [InlineData("WebSearch", ActorState.Library, ActorActivity.Web)]
    [InlineData("WebFetch", ActorState.Library, ActorActivity.Web)]
    [InlineData("mcp__tfs__get_pull_request", ActorState.Computer, ActorActivity.Mcp)]
    [InlineData("Read", ActorState.Library, null)]
    [InlineData("Bash", ActorState.Computer, null)]
    public void Tool_sets_the_activity_beside_the_state(string tool, string state, string? activity)
    {
        _state.Apply(1, Ev("PreToolUse", tool: tool), T0);
        Assert.Equal((state, activity), (Session().State, Session().Activity));

        _state.Apply(1, Ev("PostToolUse", tool: tool), T0);
        Assert.Equal((ActorState.Thinking, (string?)null), (Session().State, Session().Activity));
    }

    [Fact]
    public void Subagent_has_its_own_activity_and_signals()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        _state.Apply(1, Ev("PreToolUse", tool: "WebFetch", agentId: "a1"), T0);
        Assert.Equal(ActorActivity.Web, Subagent().Activity);
        Assert.Null(Session().Activity);

        _state.Apply(1, Ev("PostToolUseFailure", tool: "WebFetch", agentId: "a1"), T0);
        Assert.Equal((ActorSignal.ToolFailed, 1), (Subagent().Signal, Subagent().SignalSeq));
        Assert.Equal(0, Session().SignalSeq);
    }

    [Fact]
    public void PreCompact_tidies_up_until_the_next_event()
    {
        _state.Apply(1, Ev("PreCompact"), T0);
        Assert.Equal((ActorState.Thinking, ActorActivity.Compact), (Session().State, Session().Activity));

        _state.Apply(1, Ev("SessionStart"), T0);
        Assert.Equal((ActorState.Idle, (string?)null), (Session().State, Session().Activity));
    }

    [Fact]
    public void StopFailure_ends_the_turn_as_blocked_and_removes_subagents()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        _state.Apply(1, Ev("StopFailure"), T0);

        Assert.Equal((ActorState.Idle, ActorActivity.Blocked), (Session().State, Session().Activity));
        Assert.Equal(0, Session().SignalSeq);
        Assert.Empty(_state.Live().Item2);

        _state.Apply(1, Ev("Notification", notification: "idle_prompt"), T0);
        Assert.Equal(ActorActivity.Blocked, Session().Activity);

        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        Assert.Null(Session().Activity);
    }

    [Fact]
    public void Every_failed_tool_is_a_new_signal_even_when_nothing_else_changes()
    {
        _state.Apply(1, Ev("PostToolUseFailure", tool: "Bash"), T0);
        var deltas = _state.Apply(1, Ev("PostToolUseFailure", tool: "Bash"), T0);

        var d = Assert.IsType<SessionUpdated>(Assert.Single(deltas));
        Assert.Equal((ActorSignal.ToolFailed, 2), (d.Session.Signal, d.Session.SignalSeq));
    }

    [Fact]
    public void Stop_signals_a_finished_turn_only_once()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("Stop"), T0);
        Assert.Equal((ActorSignal.TurnDone, 1), (Session().Signal, Session().SignalSeq));

        Assert.Empty(_state.Apply(1, Ev("Stop"), T0));
    }

    [Fact]
    public void TaskCompleted_signals_without_changing_what_the_session_does()
    {
        _state.Apply(1, Ev("PreToolUse", tool: "mcp__x__y"), T0);
        _state.Apply(1, Ev("TaskCompleted"), T0);

        Assert.Equal((ActorState.Computer, ActorActivity.Mcp), (Session().State, Session().Activity));
        Assert.Equal((ActorSignal.TaskDone, 1), (Session().Signal, Session().SignalSeq));
    }

    [Fact]
    public void Repeated_identical_event_emits_no_delta()
    {
        var first = _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);
        var second = _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0.AddSeconds(2));

        Assert.Single(first);
        Assert.Empty(second);
        Assert.Equal(T0.AddSeconds(2), Session().LastEventAt);
    }

    [Fact]
    public void Expire_active_to_idle_after_10_min()
    {
        _state.Apply(1, Ev("PreToolUse", tool: "Bash"), T0);

        Assert.Empty(_state.Expire(T0.AddMinutes(10).AddTicks(-1)));
        var deltas = _state.Expire(T0.AddMinutes(10));

        var d = Assert.IsType<SessionUpdated>(Assert.Single(deltas));
        Assert.Equal(ActorState.Idle, d.Session.State);
        Assert.Equal(ActorState.Idle, Session().State);
        Assert.Empty(_state.Expire(T0.AddMinutes(11)));
    }

    [Fact]
    public void Expire_idle_removed_after_30_min()
    {
        _state.Apply(1, Ev("SessionStart"), T0);

        Assert.Empty(_state.Expire(T0.AddMinutes(29)));
        var deltas = _state.Expire(T0.AddMinutes(30));

        var d = Assert.IsType<SessionRemoved>(Assert.Single(deltas));
        Assert.Equal("1:s1", d.Key);
        Assert.Empty(_state.Live().Item1);
    }

    [Fact]
    public void Expire_removes_subagents_of_removed_session_before_session()
    {
        var state = new OfficeState(new ToolClassifier(), new OfficeOptions { SubagentTimeoutMinutes = 60 });
        state.Apply(1, Ev("Stop"), T0);
        // a subagent event after Stop lazily recreates the subagent while the session stays idle
        state.Apply(1, Ev("PreToolUse", agentId: "a1", tool: "Bash"), T0);
        Assert.Single(state.Live().Item2);

        var deltas = state.Expire(T0.AddMinutes(30));

        Assert.Equal(["subagentRemoved", "sessionRemoved"], deltas.Select(d => d.Kind).ToArray());
        Assert.Empty(state.Live().Item1);
        Assert.Empty(state.Live().Item2);
    }

    [Fact]
    public void Expire_subagent_after_10_min()
    {
        _state.Apply(1, Ev("UserPromptSubmit"), T0);
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        // keep the session alive
        _state.Apply(1, Ev("PreToolUse", tool: "Bash"), T0.AddMinutes(9));

        Assert.Empty(_state.Expire(T0.AddMinutes(9)));
        var deltas = _state.Expire(T0.AddMinutes(10));

        var d = Assert.IsType<SubagentRemoved>(Assert.Single(deltas));
        Assert.Equal("1:s1:a1", d.Key);
        Assert.Empty(_state.Live().Item2);
        Assert.Single(_state.Live().Item1);
    }

    [Fact]
    public void RemoveUser_removes_sessions_and_subagents()
    {
        _state.Apply(1, Ev("SubagentStart", agentId: "a1"), T0);
        _state.Apply(1, Ev("PreToolUse", session: "s2", tool: "Read"), T0);
        _state.Apply(2, Ev("PreToolUse", tool: "Read"), T0);

        var deltas = _state.RemoveUser(1);

        Assert.Equal(
            ["subagentRemoved", "sessionRemoved", "sessionRemoved"],
            deltas.Select(d => d.Kind).ToArray());
        var (sessions, subagents) = _state.Live();
        Assert.Equal("2:s1", Assert.Single(sessions).Key);
        Assert.Empty(subagents);
    }

    [Fact]
    public void Events_of_removed_user_are_ignored_until_unblocked()
    {
        _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);
        _state.RemoveUser(1);

        var ignored = _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0); // in-flight ingest after removal

        Assert.Empty(ignored);
        Assert.Empty(_state.Live().Item1);

        _state.Unblock(1);
        var applied = _state.Apply(1, Ev("PreToolUse", tool: "Read"), T0);

        Assert.IsType<SessionUpdated>(Assert.Single(applied));
        Assert.Equal("1:s1", Assert.Single(_state.Live().Item1).Key);
    }
}
