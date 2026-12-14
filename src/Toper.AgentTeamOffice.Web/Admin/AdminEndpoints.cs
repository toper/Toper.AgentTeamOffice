using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;
using Toper.AgentTeamOffice.Web.Plugin;
using Toper.AgentTeamOffice.Web.Profile;

namespace Toper.AgentTeamOffice.Web.Admin;

public static partial class AdminEndpoints
{
    public const int MaxPasswordLength = 256;

    public sealed record CreateUserRequest(string? Login, string? DisplayName, string? Password, string? Color, int? Desk, bool IsAdmin);
    public sealed record UpdateUserRequest(string? DisplayName, string? Color, int? Desk, bool IsAdmin, bool IsActive);
    public sealed record ResetPasswordRequest(string? Password);
    public sealed record CharacterRequest(string? Character);

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex ColorPattern();

    private static bool ValidPassword(string? p) =>
        p is not null && p.Length >= ProfileEndpoints.MinPasswordLength && p.Length <= MaxPasswordLength;

    private static bool ValidProfile(string? displayName, string? color, int? desk, UserDirectory directory) =>
        !string.IsNullOrWhiteSpace(displayName) && displayName.Trim().Length <= 100
        && color is not null && ColorPattern().IsMatch(color)
        && (desk is null || (desk >= 1 && desk <= DeskPlan.AssignableFor(directory.DeskCount)));

    private static IEnumerable<OfficeDelta> LiveDeltasOf(OfficeState state, int userId)
    {
        var (sessions, subagents) = state.Live();
        foreach (var s in sessions.Where(s => s.UserId == userId)) yield return new SessionUpdated(s);
        foreach (var s in subagents.Where(s => s.UserId == userId)) yield return new SubagentUpdated(s);
    }

    public static IEndpointRouteBuilder MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/admin").RequireAuthorization(AuthEndpoints.AdminPolicy);

        // Desks an admin may assign: the office's desks plus one more pair (assigning one grows the office).
        group.MapGet("/settings", (UserDirectory directory) =>
            Results.Ok(new { DeskCount = DeskPlan.AssignableFor(directory.DeskCount) }));

        group.MapGet("/users", async (AppDbContext db) =>
        {
            var users = await db.Users.AsNoTracking()
                .OrderBy(u => u.Id)
                .Select(u => new
                {
                    u.Id, u.Login, u.DisplayName, u.Color, u.Desk, u.Character, u.IsAdmin, u.IsActive, u.IsPluginAccount,
                    KeyCount = db.ApiKeys.Count(k => k.UserId == u.Id && k.RevokedAt == null),
                })
                .ToListAsync();
            return Results.Ok(users);
        });

        // Name checks and the writes that follow them run under the plugin-account gate, like enrollment:
        // otherwise an enrollment and an admin write could both see a name as free.
        group.MapPost("/users", async (CreateUserRequest body, AppDbContext db, IPasswordHasher<User> hasher,
            UserDirectory directory, IOfficeSink sink, TimeProvider time, PluginAccountService accounts) =>
        {
            var login = body.Login?.Trim();
            if (string.IsNullOrEmpty(login) || login.Length > 64
                || !ValidPassword(body.Password)
                || !ValidProfile(body.DisplayName, body.Color, body.Desk, directory))
                return Results.BadRequest();

            var user = new User
            {
                Login = login,
                DisplayName = body.DisplayName!.Trim(),
                Color = body.Color!,
                Desk = body.Desk,
                IsAdmin = body.IsAdmin,
                IsActive = true,
                CreatedAt = time.GetUtcNow(),
            };
            user.PasswordHash = hasher.HashPassword(user, body.Password!); // slow: outside the gate

            return await accounts.RunExclusiveAsync(async () =>
            {
                if (await db.Users.AnyAsync(u => u.Login == login)) return Results.Conflict();
                if (body.Desk is { } desk && await db.Users.AnyAsync(u => u.Desk == desk)) return Results.Conflict();
                if (await PluginNames.CollidesAsync(db, PluginNames.KeyOf(user.DisplayName), forPluginAccount: false))
                    return Results.Conflict(new { error = "name_taken" }); // the name belongs to a plugin account

                db.Users.Add(user);
                try { await db.SaveChangesAsync(); }
                catch (DbUpdateException) { return Results.Conflict(); }

                await directory.ReloadAsync();
                if (directory.Find(user.Id) is { } view) sink.Publish([new UserUpdated(view)]);
                return Results.Created($"/api/admin/users/{user.Id}", new { user.Id });
            });
        });

        group.MapPut("/users/{id:int}", async (int id, UpdateUserRequest body, ClaimsPrincipal principal, AppDbContext db,
            UserDirectory directory, OfficeState state, ApiKeyService keys, IOfficeSink sink,
            PluginAccountService accounts) =>
        {
            if (!ValidProfile(body.DisplayName, body.Color, body.Desk, directory)) return Results.BadRequest();
            if (id == int.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!) && (!body.IsActive || !body.IsAdmin))
                return Results.BadRequest();

            return await accounts.RunExclusiveAsync(async () =>
            {
                var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
                if (user is null) return Results.NotFound();
                var displayName = body.DisplayName!.Trim();
                string key;
                if (user.IsPluginAccount)
                {
                    // A plugin account has no password, so it must never become an admin; its name is its identity.
                    if (body.IsAdmin) return Results.BadRequest();
                    if (!PluginNames.TryNormalize(body.DisplayName, out displayName, out key)) return Results.BadRequest();
                }
                else key = PluginNames.KeyOf(displayName);
                if (key != PluginNames.KeyOf(user.DisplayName)
                    && await PluginNames.CollidesAsync(db, key, user.IsPluginAccount, exceptUserId: id))
                    return Results.Conflict(new { error = "name_taken" }); // a bare 409 means a taken desk
                if (body.Desk is { } desk && await db.Users.AnyAsync(u => u.Id != id && u.Desk == desk)) return Results.Conflict();

                var visibleBefore = directory.IsVisible(id);
                user.DisplayName = displayName;
                user.Color = body.Color!;
                user.Desk = body.Desk;
                user.IsAdmin = body.IsAdmin;
                if (user.IsActive && !body.IsActive) user.SecurityStamp = User.NewSecurityStamp(); // ends their sessions
                user.IsActive = body.IsActive;
                try { await db.SaveChangesAsync(); }
                catch (DbUpdateException) { return Results.Conflict(); }

                if (!body.IsActive) await keys.RevokeAllForUserAsync(id); // also invalidates the resolve cache
                await directory.ReloadAsync();

                var deltas = new List<OfficeDelta>();
                if (!body.IsActive || (visibleBefore && !directory.IsVisible(id)))
                {
                    deltas.AddRange(state.RemoveUser(id));
                    if (visibleBefore) deltas.Add(new UserRemoved(id));
                }
                else if (directory.Find(id) is { } view)
                {
                    deltas.Add(new UserUpdated(view));
                    // Clients dropped this user's sessions while the user was invisible: send them now.
                    if (!visibleBefore) deltas.AddRange(LiveDeltasOf(state, id));
                }
                // RemoveUser blocks late events of the user; only a deactivated user stays blocked
                // (reactivation, or an active user losing the desk, must not drop their events).
                if (body.IsActive) state.Unblock(id);
                sink.Publish(deltas);
                return Results.NoContent();
            });
        });

        group.MapPut("/users/{id:int}/character", (int id, CharacterRequest body, AppDbContext db,
            UserDirectory directory, IOfficeSink sink, PluginAccountService accounts) =>
            Characters.SetAsync(db, directory, sink, accounts, id, body.Character));

        group.MapPost("/users/{id:int}/reset-password", async (int id, ResetPasswordRequest body, AppDbContext db, IPasswordHasher<User> hasher) =>
        {
            if (!ValidPassword(body.Password)) return Results.BadRequest();
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
            if (user is null) return Results.NotFound();
            if (user.IsPluginAccount) return Results.BadRequest(); // plugin accounts never log in with a password
            user.PasswordHash = hasher.HashPassword(user, body.Password!);
            user.SecurityStamp = User.NewSecurityStamp(); // ends the user's existing sessions
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        group.MapGet("/keys", async (AppDbContext db) =>
        {
            var keys = await db.ApiKeys.AsNoTracking()
                .OrderBy(k => k.Id)
                .Join(db.Users, k => k.UserId, u => u.Id, (k, u) => new
                {
                    k.Id, k.UserId, UserDisplayName = u.DisplayName, u.IsPluginAccount, k.Name, k.Prefix, k.CreatedAt, k.LastUsedAt, k.RevokedAt,
                })
                .ToListAsync();
            return Results.Ok(keys);
        });

        group.MapDelete("/keys/{id:int}", async (int id, AppDbContext db, ApiKeyService keys) =>
        {
            if (!await db.ApiKeys.AnyAsync(k => k.Id == id)) return Results.NotFound();
            await keys.RevokeAsync(id);
            return Results.NoContent();
        });

        return app;
    }
}
