using System.Text.RegularExpressions;

namespace Toper.AgentTeamOffice.Web.Auth;

/// <summary>Key format: <c>ato_&lt;prefix8&gt;_&lt;secret&gt;</c>, prefix = 8 chars [a-z0-9].</summary>
public static partial class ApiKeyFormat
{
    public const string Scheme = "ato_";
    public const int PrefixLength = 8;

    [GeneratedRegex("^ato_([a-z0-9]+)_.+$")]
    private static partial Regex KeyPattern();

    public static bool TryGetPrefix(string? key, out string prefix)
    {
        var m = key is null ? null : KeyPattern().Match(key);
        prefix = m is { Success: true } ? m.Groups[1].Value : "";
        return prefix.Length == PrefixLength;
    }
}
