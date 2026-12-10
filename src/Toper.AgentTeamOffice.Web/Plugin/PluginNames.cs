using System.Text;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Plugin;

/// <summary>
/// Display names of plugin accounts. The name is the identity of a plugin account, so two spellings of the
/// same name (case, surrounding or repeated whitespace, NFC vs NFD) must map to the same key.
/// </summary>
public static class PluginNames
{
    public const int MaxLength = 100;

    /// <summary>
    /// <paramref name="name"/>: NFC, trimmed, whitespace runs collapsed to one space; control characters left
    /// after that are rejected, as is invalid Unicode; 1..<see cref="MaxLength"/> characters.
    /// <paramref name="key"/>: the name in NFKC, lower-cased (the identity used for matching).
    /// </summary>
    public static bool TryNormalize(string? raw, out string name, out string key)
    {
        name = key = "";
        if (raw is null) return false;
        string collapsed;
        try { collapsed = Collapse(raw.Normalize(NormalizationForm.FormC)); }
        catch (ArgumentException) { return false; } // lone surrogates cannot be normalized
        if (collapsed.Length is 0 or > MaxLength || collapsed.Any(char.IsControl)) return false;
        name = collapsed;
        key = KeyOfNormalized(collapsed);
        return true;
    }

    /// <summary>
    /// Accounts (tracked) whose display name has <paramref name="key"/>; existing names go through the same
    /// normalization, so a password account named "Ala  Kot" collides with "ala kot". Loads all accounts: a team
    /// is about ten people.
    /// </summary>
    public static async Task<List<User>> FindByKeyAsync(AppDbContext db, string key)
    {
        var users = await db.Users.ToListAsync();
        return users.Where(u => KeyOf(u.DisplayName) == key).ToList();
    }

    private static string KeyOf(string displayName)
    {
        if (TryNormalize(displayName, out _, out var key)) return key;
        try { return KeyOfNormalized(Collapse(displayName)); }
        catch (ArgumentException) { return displayName; }
    }

    private static string KeyOfNormalized(string name) => name.Normalize(NormalizationForm.FormKC).ToLowerInvariant();

    private static string Collapse(string value)
    {
        var sb = new StringBuilder(value.Length);
        var pendingSpace = false;
        foreach (var c in value)
        {
            if (char.IsWhiteSpace(c))
            {
                pendingSpace = sb.Length > 0;
                continue;
            }
            if (pendingSpace) sb.Append(' ');
            pendingSpace = false;
            sb.Append(c);
        }
        return sb.ToString();
    }
}
