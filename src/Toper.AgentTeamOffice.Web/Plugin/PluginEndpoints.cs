using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Plugin;

public static class PluginEndpoints
{
    public sealed record EnrollRequest(string? Code, string? DisplayName, string? Machine);
    public sealed record RenameRequest(string? DisplayName);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static IEndpointRouteBuilder MapPluginEndpoints(this IEndpointRouteBuilder app)
    {
        // "enroll" (10 / min / IP) is the endpoint's rate-limiting policy; wrong codes additionally count
        // towards FailedAuthLimiter (30 failed auths / min / IP), enforced in the handler like ingest does.
        app.MapPost("/api/v1/enroll", EnrollAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.Enroll);
        // Bearer endpoints of the plugin: "ingest" (per key) as the policy, failed auths count like in ingest.
        app.MapPut("/api/v1/me/name", RenameAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.Ingest);
        app.MapPost("/api/v1/login-link", LoginLinkAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.Ingest);
        return app;
    }

    private static async Task<IResult> EnrollAsync(
        HttpContext ctx, OfficeOptions options, FailedAuthLimiter failedAuth, PluginAccountService accounts)
    {
        // Disabled enrollment answers 404 before anything else (the body is read by hand for that reason).
        if (options.EnrollCode is null) return Results.NotFound();

        var ip = ctx.Connection.RemoteIpAddress;
        if (failedAuth.IsBlocked(ip?.ToString() ?? "unknown"))
            return Results.StatusCode(StatusCodes.Status429TooManyRequests);

        var body = await ReadAsync(ctx);
        if (!CodeMatches(body?.Code, options.EnrollCode))
        {
            return failedAuth.TryConsumeFailedAuth(ip)
                ? Results.Json(new { error = "bad_code" }, statusCode: StatusCodes.Status403Forbidden)
                : Results.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        if (!PluginNames.TryNormalize(body!.DisplayName, out var name, out var key)) return Results.BadRequest();

        var outcome = await accounts.EnrollAsync(name, key, body.Machine);
        return outcome.Status switch
        {
            EnrollStatus.Created or EnrollStatus.KeyAdded => Results.Json(
                new { key = outcome.Key, displayName = outcome.DisplayName, desk = outcome.Desk },
                statusCode: StatusCodes.Status201Created),
            EnrollStatus.NameTaken => Results.Conflict(new { error = "name_taken" }),
            _ => Results.Json(new { error = "blocked" }, statusCode: StatusCodes.Status403Forbidden),
        };
    }

    private static async Task<IResult> RenameAsync(
        HttpContext ctx, ApiKeyService keys, FailedAuthLimiter failedAuth, PluginAccountService accounts)
    {
        var (key, rejected) = await AuthenticateAsync(ctx, keys, failedAuth);
        if (rejected is not null) return rejected;

        RenameRequest? body;
        try { body = await JsonSerializer.DeserializeAsync<RenameRequest>(ctx.Request.Body, Json, ctx.RequestAborted); }
        catch (JsonException) { return Results.BadRequest(); }
        if (!PluginNames.TryNormalize(body?.DisplayName, out var name, out var nameKey)) return Results.BadRequest();

        return await accounts.RenameAsync(key!.UserId, name, nameKey) switch
        {
            RenameStatus.Renamed => Results.Ok(new { displayName = name }),
            RenameStatus.NameTaken => Results.Conflict(new { error = "name_taken" }),
            _ => Results.StatusCode(StatusCodes.Status403Forbidden), // a password account's key
        };
    }

    /// <summary>
    /// One-time login link for the key's plugin account. The token goes only after '#': the fragment never reaches
    /// the server's logs or a Referer header.
    /// </summary>
    private static async Task<IResult> LoginLinkAsync(
        HttpContext ctx, ApiKeyService keys, FailedAuthLimiter failedAuth, AppDbContext db, LoginLinkStore links, OfficeOptions options)
    {
        var (key, rejected) = await AuthenticateAsync(ctx, keys, failedAuth);
        if (rejected is not null) return rejected;
        if (!await db.Users.AnyAsync(u => u.Id == key!.UserId && u.IsPluginAccount))
            return Results.StatusCode(StatusCodes.Status403Forbidden);

        var baseUrl = string.IsNullOrWhiteSpace(options.PublicUrl)
            ? $"{ctx.Request.Scheme}://{ctx.Request.Host}"
            : options.PublicUrl.TrimEnd('/');
        return Results.Ok(new { url = $"{baseUrl}/login/link#{links.Issue(key!.UserId)}" });
    }

    /// <summary>Bearer authentication as in ingest: every failure consumes a FailedAuthLimiter permit (429 once exhausted).</summary>
    private static async Task<(ResolvedKey? Key, IResult? Rejected)> AuthenticateAsync(
        HttpContext ctx, ApiKeyService keys, FailedAuthLimiter failedAuth)
    {
        var ip = ctx.Connection.RemoteIpAddress;
        if (failedAuth.IsBlocked(ip?.ToString() ?? "unknown"))
            return (null, Results.StatusCode(StatusCodes.Status429TooManyRequests));
        var key = await BearerAuth.AuthenticateAsync(ctx, keys);
        if (key is not null) return (key, null);
        return (null, failedAuth.TryConsumeFailedAuth(ip)
            ? Results.Unauthorized()
            : Results.StatusCode(StatusCodes.Status429TooManyRequests));
    }

    /// <summary>Malformed or non-object JSON counts as a request without a code.</summary>
    private static async Task<EnrollRequest?> ReadAsync(HttpContext ctx)
    {
        try { return await JsonSerializer.DeserializeAsync<EnrollRequest>(ctx.Request.Body, Json, ctx.RequestAborted); }
        catch (JsonException) { return null; }
    }

    /// <summary>Constant-time comparison (SHA-256 of both sides, so lengths never differ).</summary>
    private static bool CodeMatches(string? given, string expected)
    {
        if (string.IsNullOrEmpty(given)) return false;
        return CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(given)),
            SHA256.HashData(Encoding.UTF8.GetBytes(expected)));
    }
}
