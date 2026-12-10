namespace Toper.AgentTeamOffice.Web.Ingest;

/// <summary>Wire format of a hook event. Unknown JSON fields are ignored by the deserializer.</summary>
public sealed record HookEventDto(
    int Protocol,
    string? Event,
    string? SessionId,
    string? AgentId,
    string? AgentType,
    string? Tool,
    string? NotificationType,
    string? Folder,
    string? Branch,
    string? Title,
    string? Ts,
    string? Client);
