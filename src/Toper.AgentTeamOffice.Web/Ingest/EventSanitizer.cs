using System.Text;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Web.Ingest;

public static class EventSanitizer
{
    private const int MaxText = 120;
    private const int MaxId = 100;

    /// <summary>Returns null when Event or SessionId is missing (after cleaning).</summary>
    public static HookEvent? Sanitize(HookEventDto dto)
    {
        var ev = Clean(dto.Event, MaxText);
        var sessionId = Clean(dto.SessionId, MaxId);
        if (ev is null || sessionId is null) return null;

        return new HookEvent(
            ev,
            sessionId,
            Clean(dto.AgentId, MaxId),
            Clean(dto.AgentType, MaxText),
            Clean(dto.Tool, MaxText),
            Clean(dto.NotificationType, MaxText),
            Clean(dto.Folder, MaxText),
            Clean(dto.Branch, MaxText),
            Clean(dto.Title, MaxText));
    }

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
