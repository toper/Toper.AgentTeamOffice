namespace Toper.AgentTeamOffice.Web.Office;

public enum ToolActivity { Library, Computer, Ignored }

public static class ActorState
{
    public const string Computer = "computer";
    public const string Library = "library";
    public const string Thinking = "thinking";
    public const string Waiting = "waiting";
    public const string Idle = "idle";
}

/// <summary>
/// What exactly the actor does within its <see cref="ActorState"/>; null when the state says it all. Sent beside the
/// state, so clients that do not know an activity still show the state.
/// </summary>
public static class ActorActivity
{
    /// <summary>Searching or fetching from the internet (state: library).</summary>
    public const string Web = "web";
    /// <summary>Calling an MCP tool (state: computer).</summary>
    public const string Mcp = "mcp";
    /// <summary>Compacting the conversation (state: thinking).</summary>
    public const string Compact = "compact";
    /// <summary>The turn ended with an API error, e.g. a usage limit (state: idle).</summary>
    public const string Blocked = "blocked";
}

/// <summary>Something that just happened; shown for a moment, unlike a state.</summary>
public static class ActorSignal
{
    public const string ToolFailed = "toolFailed";
    public const string TurnDone = "turnDone";
    public const string TaskDone = "taskDone";
}

/// <summary>Sanitized hook event (the ingest DTO after validation).</summary>
public sealed record HookEvent(
    string Event,
    string SessionId,
    string? AgentId,
    string? AgentType,
    string? Tool,
    string? NotificationType);

/// <summary>
/// <see cref="Signal"/> is the last signal and <see cref="SignalSeq"/> counts them: a client shows it when the count grows.
/// </summary>
public sealed record SessionView(
    string Key,
    int UserId,
    string SessionId,
    string State,
    DateTimeOffset LastEventAt,
    string? Activity = null,
    string? Signal = null,
    int SignalSeq = 0);

public sealed record SubagentView(
    string Key,
    string SessionKey,
    int UserId,
    string AgentId,
    string? AgentType,
    string State,
    DateTimeOffset LastEventAt,
    string? Activity = null,
    string? Signal = null,
    int SignalSeq = 0);

/// <summary><see cref="Character"/>: chosen model id, or null (clients pick one from the id).</summary>
public sealed record UserView(int Id, string DisplayName, string Color, int? Desk, string? Character = null);

public sealed record OfficeSnapshot(
    int DeskCount,
    IReadOnlyList<UserView> Users,
    IReadOnlyList<SessionView> Sessions,
    IReadOnlyList<SubagentView> Subagents);

public abstract record OfficeDelta(string Kind);

public sealed record SessionUpdated(SessionView Session) : OfficeDelta("sessionUpdated");

public sealed record SessionRemoved(string Key) : OfficeDelta("sessionRemoved");

public sealed record SubagentUpdated(SubagentView Subagent) : OfficeDelta("subagentUpdated");

public sealed record SubagentRemoved(string Key) : OfficeDelta("subagentRemoved");

public sealed record UserUpdated(UserView User) : OfficeDelta("userUpdated");

public sealed record UserRemoved(int UserId) : OfficeDelta("userRemoved");

/// <summary>The office grew or shrank: clients rebuild the room for <see cref="DeskCount"/> desks.</summary>
public sealed record DeskCountChanged(int DeskCount) : OfficeDelta("deskCountChanged");
