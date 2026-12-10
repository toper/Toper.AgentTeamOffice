using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace Toper.AgentTeamOffice.Web.Auth;

public static class RateLimits
{
    public const string Login = "login";
    public const string Ingest = "ingest";
    public const string IngestUnauth = "ingest-unauth";

    private const string LoginItemKey = "ato.login";
    private const int LoginAttempts = 10;

    public static IServiceCollection AddOfficeRateLimits(this IServiceCollection services)
    {
        services.AddSingleton<FailedAuthLimiter>();
        services.AddOptions<RateLimiterOptions>().Configure<OfficeOptions, FailedAuthLimiter>((o, office, failed) =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            o.AddPolicy(Login, ctx => RateLimitPartition.GetFixedWindowLimiter(
                $"{ClientIp(ctx)}|{ctx.Items[LoginItemKey]}".ToLowerInvariant(),
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = LoginAttempts,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                }));

            // Partition = key prefix (first 8 chars of the bearer token); unauthenticated -> IP.
            o.AddPolicy(Ingest, ctx => RateLimitPartition.GetTokenBucketLimiter(
                KeyPrefix(ctx) ?? "ip:" + ClientIp(ctx),
                _ => new TokenBucketRateLimiterOptions
                {
                    TokenLimit = office.IngestPerKeyPerSecond * 2,
                    TokensPerPeriod = office.IngestPerKeyPerSecond,
                    ReplenishmentPeriod = TimeSpan.FromSeconds(1),
                    QueueLimit = 0,
                    AutoReplenishment = true,
                }));

            // Rejects (429) once the IP has accumulated too many failed auths; the ingest endpoint
            // feeds the counter via FailedAuthLimiter.TryConsumeFailedAuth on every 401.
            o.AddPolicy(IngestUnauth, ctx => failed.IsBlocked(ClientIp(ctx))
                ? RateLimitPartition.GetFixedWindowLimiter("blocked", _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = 0,
                    Window = TimeSpan.FromMinutes(1),
                })
                : RateLimitPartition.GetNoLimiter("ok"));
        });
        services.AddRateLimiter(_ => { });
        return services;
    }

    /// <summary>
    /// Must run before UseRateLimiter: extracts the login name from the JSON body so the
    /// "login" policy can partition by IP + login (partitioners are synchronous).
    /// </summary>
    public static IApplicationBuilder UseLoginRateLimitKey(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            if (HttpMethods.IsPost(ctx.Request.Method) && ctx.Request.Path.Equals("/api/auth/login"))
            {
                ctx.Request.EnableBuffering();
                try
                {
                    using var doc = await JsonDocument.ParseAsync(ctx.Request.Body);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object
                        && doc.RootElement.TryGetProperty("login", out var login)
                        && login.ValueKind == JsonValueKind.String)
                    {
                        ctx.Items[LoginItemKey] = login.GetString();
                    }
                }
                catch (JsonException) { }
                ctx.Request.Body.Position = 0;
            }
            await next();
        });

    private static string ClientIp(HttpContext ctx) =>
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static string? KeyPrefix(HttpContext ctx)
    {
        var header = ctx.Request.Headers.Authorization.ToString();
        const string scheme = "Bearer ";
        if (!header.StartsWith(scheme, StringComparison.OrdinalIgnoreCase)) return null;
        var token = header[scheme.Length..].Trim();
        return token.Length >= 8 ? token[..8] : null;
    }
}

/// <summary>Per-IP fixed window (30 / min) counting failed ingest authentications.</summary>
public sealed class FailedAuthLimiter(TimeProvider time)
{
    private const int Limit = 30;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    private readonly ConcurrentDictionary<string, (DateTimeOffset WindowStart, int Count)> _state = new();

    /// <summary>Records a failed auth; returns false when the IP has exceeded the limit.</summary>
    public bool TryConsumeFailedAuth(IPAddress? ip)
    {
        var key = ip?.ToString() ?? "unknown";
        var now = time.GetUtcNow();
        var entry = _state.AddOrUpdate(key,
            _ => (now, 1),
            (_, e) => now - e.WindowStart >= Window ? (now, 1) : (e.WindowStart, e.Count + 1));
        return entry.Count <= Limit;
    }

    internal bool IsBlocked(string ip)
    {
        if (!_state.TryGetValue(ip, out var e)) return false;
        return time.GetUtcNow() - e.WindowStart < Window && e.Count >= Limit;
    }
}
