using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Toper.AgentTeamOffice.Web.Profile;

/// <summary>Builds the fragment of <c>~/.claude/settings.json</c> that registers the hook script.</summary>
public static class HookConfigBuilder
{
    public const string Windows = "windows";
    public const string Unix = "unix";

    /// <summary>Placeholder in the Windows script path, replaced by the user (see instructions).</summary>
    public const string UserPlaceholder = "<UŻYTKOWNIK>";

    private static readonly string[] Events =
    [
        "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
        "SubagentStart", "SubagentStop", "Stop", "Notification", "PermissionRequest",
        "PreCompact", "StopFailure", "TaskCompleted",
    ];

    private static readonly HashSet<string> MatcherEvents =
        ["PreToolUse", "PostToolUse", "PostToolUseFailure", "Notification", "PermissionRequest"];

    private static readonly JsonSerializerOptions Json = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, // readable when pasted: no \u escapes for < > Ż
    };

    public static bool IsSupportedOs(string? os) => os is Windows or Unix;

    public static string ScriptFile(string os) => os == Windows ? "ato-hook.ps1" : "ato-hook.sh";

    private static string Command(string os) => os switch
    {
        Windows => $"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"C:/Users/{UserPlaceholder}/.claude/hooks/ato-hook.ps1\"",
        Unix => "bash \"$HOME/.claude/hooks/ato-hook.sh\"",
        _ => throw new ArgumentOutOfRangeException(nameof(os), os, "Expected 'windows' or 'unix'"),
    };

    public static string Build(string os, string publicUrl, string key)
    {
        var command = Command(os);
        var hooks = new JsonObject();
        foreach (var name in Events)
        {
            var entry = new JsonObject();
            if (MatcherEvents.Contains(name)) entry["matcher"] = "*";
            entry["hooks"] = new JsonArray(new JsonObject
            {
                ["type"] = "command",
                ["command"] = command,
                ["async"] = true,
            });
            hooks[name] = new JsonArray(entry);
        }

        var root = new JsonObject
        {
            ["env"] = new JsonObject { ["ATO_URL"] = publicUrl, ["ATO_KEY"] = key },
            ["hooks"] = hooks,
        };
        return root.ToJsonString(Json);
    }
}
