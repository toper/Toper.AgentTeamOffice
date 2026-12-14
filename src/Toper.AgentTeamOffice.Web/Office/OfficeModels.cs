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

/// <summary>Sanitized hook event (the ingest DTO after validation).</summary>
public sealed record HookEvent(
    string Event,
    string SessionId,
    string? AgentId,
    string? AgentType,
    string? Tool,
    string? NotificationType,
    string? Folder,
    string? Branch,
    string? Title);

public sealed record SessionView(
    string Key,
    int UserId,
    string SessionId,
    string? Folder,
    string? Branch,
    string? Title,
    string State,
    DateTimeOffset LastEventAt);

public sealed record SubagentView(
    string Key,
    string SessionKey,
    int UserId,
    string AgentId,
    string? AgentType,
    string State,
    DateTimeOffset LastEventAt);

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
