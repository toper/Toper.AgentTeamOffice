using System.Text;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Web.Ingest;

public static class EventSanitizer
{
    private const int MaxText = 120;
    private const int MaxId = 100;

    /// <summary>
    /// Returns null when Event or SessionId is missing (after cleaning), or when SessionId/AgentId
    /// contains ':' (the separator of OfficeState's composite keys).
    /// </summary>
    public static HookEvent? Sanitize(HookEventDto dto)
    {
        var ev = Clean(dto.Event, MaxText);
        var sessionId = Clean(dto.SessionId, MaxId);
        var agentId = Clean(dto.AgentId, MaxId);
        if (ev is null || sessionId is null) return null;
        if (sessionId.Contains(':') || agentId?.Contains(':') == true) return null;

        return new HookEvent(
            ev,
            sessionId,
            agentId,
            Clean(dto.AgentType, MaxText),
            Clean(dto.Tool, MaxText),
            Clean(dto.NotificationType, MaxText),
            Clean(LastSegment(dto.Folder), MaxText),
            Clean(dto.Branch, MaxText),
            Clean(dto.Title, MaxText));
    }

    // Only the last folder name may be stored, even if a client sends a whole path.
    private static string? LastSegment(string? path) =>
        path?.Split(['/', '\\'], StringSplitOptions.RemoveEmptyEntries).LastOrDefault();

    private static string? Clean(string? value, int max)
    {
        if (value is null) return null;
        var sb = new StringBuilder(value.Length);
        foreach (var c in value)
            if (!char.IsControl(c)) sb.Append(c);
        var s = sb.ToString().Trim();
        if (s.Length > max)
        {
            var cut = max;
            // do not split a surrogate pair
            if (char.IsHighSurrogate(s[cut - 1])) cut--;
            s = s[..cut].TrimEnd();
        }
        return s.Length == 0 ? null : s;
    }
}
