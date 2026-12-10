using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Toper.AgentTeamOffice.Web.Auth;

namespace Toper.AgentTeamOffice.Web.Plugin;

public static class PluginEndpoints
{
    public sealed record EnrollRequest(string? Code, string? DisplayName, string? Machine);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static IEndpointRouteBuilder MapPluginEndpoints(this IEndpointRouteBuilder app)
    {
        // "enroll" (10 / min / IP) is the endpoint's rate-limiting policy; wrong codes additionally count
        // towards FailedAuthLimiter (30 failed auths / min / IP), enforced in the handler like ingest does.
        app.MapPost("/api/v1/enroll", EnrollAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.Enroll);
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
