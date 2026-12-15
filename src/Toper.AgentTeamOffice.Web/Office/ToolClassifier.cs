namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Maps a tool name to the activity it represents (library / computer / ignored).</summary>
public sealed class ToolClassifier
{
    private static readonly string[] DefaultLibrary = ["Read", "Grep", "Glob", "WebSearch", "WebFetch", "LSP", "ToolSearch"];
    private static readonly string[] DefaultLibraryPrefixes = ["ListMcpResources", "ReadMcpResource"];
    private static readonly string[] DefaultIgnored = ["Task", "Agent"];

    private static readonly HashSet<string> Web = new(["WebSearch", "WebFetch"], StringComparer.Ordinal);

    private readonly HashSet<string> _library;
    private readonly string[] _libraryPrefixes;
    private readonly HashSet<string> _ignored;

    public ToolClassifier(
        IEnumerable<string>? library = null,
        IEnumerable<string>? libraryPrefixes = null,
        IEnumerable<string>? ignored = null)
    {
        _library = new HashSet<string>(library ?? DefaultLibrary, StringComparer.Ordinal);
        _libraryPrefixes = (libraryPrefixes ?? DefaultLibraryPrefixes).ToArray();
        _ignored = new HashSet<string>(ignored ?? DefaultIgnored, StringComparer.Ordinal);
    }

    /// <summary>The <see cref="ActorActivity"/> of a tool (internet, MCP), or null for an ordinary one.</summary>
    public static string? ActivityOf(string? tool) =>
        tool is null ? null
        : Web.Contains(tool) ? ActorActivity.Web
        : tool.StartsWith("mcp__", StringComparison.Ordinal) ? ActorActivity.Mcp
        : null;

    public ToolActivity Classify(string? tool)
    {
        if (tool is null) return ToolActivity.Computer;
        if (_ignored.Contains(tool)) return ToolActivity.Ignored;
        if (_library.Contains(tool)) return ToolActivity.Library;
        foreach (var prefix in _libraryPrefixes)
            if (tool.StartsWith(prefix, StringComparison.Ordinal)) return ToolActivity.Library;
        return ToolActivity.Computer;
    }
}
