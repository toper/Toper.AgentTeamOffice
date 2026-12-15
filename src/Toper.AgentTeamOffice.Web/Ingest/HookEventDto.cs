namespace Toper.AgentTeamOffice.Web.Ingest;

/// <summary>
/// Wire format of a hook event. Unknown JSON fields are ignored by the deserializer; that includes
/// folder, branch and title, which hook scripts send but the office must neither keep nor show.
/// </summary>
public sealed record HookEventDto(
    int Protocol,
    string? Event,
    string? SessionId,
    string? AgentId,
    string? AgentType,
    string? Tool,
    string? NotificationType,
    string? Ts,
    string? Client);
