using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Profile;

public static class ProfileEndpoints
{
    public const int MinPasswordLength = 10;

    public sealed record CreateKeyRequest(string? Name);
    public sealed record ChangePasswordRequest(string? Current, string? New);

    private static int UserId(ClaimsPrincipal p) => int.Parse(p.FindFirstValue(ClaimTypes.NameIdentifier)!);

    public static IEndpointRouteBuilder MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/profile").RequireAuthorization();

        group.MapGet("/keys", async (ClaimsPrincipal principal, AppDbContext db) =>
        {
            var userId = UserId(principal);
            var keys = await db.ApiKeys.AsNoTracking()
                .Where(k => k.UserId == userId)
                .OrderBy(k => k.Id)
                .Select(k => new { k.Id, k.Name, k.Prefix, k.CreatedAt, k.LastUsedAt, k.RevokedAt })
                .ToListAsync();
            return Results.Ok(keys);
        });

        group.MapPost("/keys", async (CreateKeyRequest body, ClaimsPrincipal principal, ApiKeyService keys) =>
        {
            var name = body.Name?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 100) return Results.BadRequest();

            var (entity, plaintext) = await keys.CreateAsync(UserId(principal), name);
            return Results.Created($"/api/profile/keys/{entity.Id}",
                new { entity.Id, entity.Name, entity.Prefix, Key = plaintext });
        });

        group.MapDelete("/keys/{id:int}", async (int id, ClaimsPrincipal principal, AppDbContext db, ApiKeyService keys) =>
        {
            var userId = UserId(principal);
            if (!await db.ApiKeys.AnyAsync(k => k.Id == id && k.UserId == userId)) return Results.NotFound();
            await keys.RevokeAsync(id);
            return Results.NoContent();
        });

        group.MapPost("/password", async (ChangePasswordRequest body, ClaimsPrincipal principal, AppDbContext db, IPasswordHasher<User> hasher) =>
        {
            if (string.IsNullOrEmpty(body.Current) || body.New is null || body.New.Length < MinPasswordLength)
                return Results.BadRequest();

            var user = await db.Users.FirstAsync(u => u.Id == UserId(principal));
            if (hasher.VerifyHashedPassword(user, user.PasswordHash, body.Current) == PasswordVerificationResult.Failed)
                return Results.BadRequest();

            user.PasswordHash = hasher.HashPassword(user, body.New);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        return app;
    }
}
