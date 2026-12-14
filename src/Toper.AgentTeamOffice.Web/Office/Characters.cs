using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Plugin;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>
/// The office character a user chose. The server only checks the id's shape: the list of models lives in the
/// frontend (scene/assets.ts), and a client that does not know an id falls back to the one picked from the user id.
/// </summary>
public static partial class Characters
{
    public const int MaxLength = 32;

    [GeneratedRegex("^[a-z0-9-]{1,32}$")]
    private static partial Regex IdPattern();

    /// <summary>Null or empty = back to the default; otherwise lowercase letters, digits and hyphens.</summary>
    public static bool IsValid(string? id) => string.IsNullOrEmpty(id) || IdPattern().IsMatch(id);

    /// <summary>
    /// Saves the choice and tells everyone watching (when the user is in the office). 400 / 404 / 204. Runs under the
    /// gate of the other user writes (admin edits, plugin renames), so save, reload and publish never interleave and
    /// the last published view is always the stored one.
    /// </summary>
    public static async Task<IResult> SetAsync(AppDbContext db, UserDirectory directory, IOfficeSink sink,
        PluginAccountService accounts, int userId, string? id)
    {
        if (!IsValid(id)) return Results.BadRequest();
        return await accounts.RunExclusiveAsync(async () =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId);
            if (user is null) return Results.NotFound();
            user.Character = string.IsNullOrEmpty(id) ? null : id;
            await db.SaveChangesAsync();
            await directory.ReloadAsync();
            if (directory.Find(userId) is { } view) sink.Publish([new UserUpdated(view)]);
            return Results.NoContent();
        });
    }
}
