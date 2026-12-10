using System.Collections.Concurrent;
using System.Collections.Frozen;
using System.Net;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.RateLimiting;

namespace Toper.AgentTeamOffice.Web.Auth;

public static class RateLimits
{
    public const string Login = "login";
    public const string Ingest = "ingest";
    public const string Enroll = "enroll";

    private const string LoginItemKey = "ato.login";
    private const int LoginAttempts = 10;
    private const int EnrollAttempts = 10;
    private const string LoginPath = "/api/auth/login";

    /// <summary>A login body is a few dozen bytes; it is read before rate limiting, so it must stay small.</summary>
    public const int MaxLoginBodyBytes = 4096;

    /// <summary>
    /// Endpoints with small JSON bodies that are read before (or without) authentication: POST/PUT bodies over <see cref="MaxLoginBodyBytes"/> get 413.
    /// Case-insensitive like routing; compared without a trailing slash, which routing also accepts.
    /// </summary>
    public static readonly FrozenSet<string> SmallBodyPaths =
        new[] { LoginPath, "/api/auth/login-link", "/api/v1/enroll", "/api/v1/me/name" }.ToFrozenSet(StringComparer.OrdinalIgnoreCase);

    public static IServiceCollection AddOfficeRateLimits(this IServiceCollection services)
    {
        services.AddSingleton<FailedAuthLimiter>();
        services.AddOptions<RateLimiterOptions>().Configure<OfficeOptions>((o, office) =>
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

            o.AddPolicy(Enroll, ctx => RateLimitPartition.GetFixedWindowLimiter(
                ClientIp(ctx),
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = EnrollAttempts,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                }));

            // Partition = API key prefix from the bearer token; missing/malformed key -> IP.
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
        });
        services.AddRateLimiter(_ => { });
        return services;
    }

    /// <summary>
    /// Must run before UseRateLimiter: extracts the login name from the JSON body so the
    /// "login" policy can partition by IP + login (partitioners are synchronous).
    /// POST/PUT bodies of <see cref="SmallBodyPaths"/> over <see cref="MaxLoginBodyBytes"/> get 413 before anything is parsed.
    /// </summary>
    public static IApplicationBuilder UseLoginRateLimitKey(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            var method = ctx.Request.Method;
            var path = (ctx.Request.Path.Value ?? "").TrimEnd('/');
            if ((HttpMethods.IsPost(method) || HttpMethods.IsPut(method)) && SmallBodyPaths.Contains(path))
            {
                if (ctx.Request.ContentLength > MaxLoginBodyBytes)
                {
                    ctx.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                    return;
                }
                if (ctx.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
                    limit.MaxRequestBodySize = MaxLoginBodyBytes;
                // bufferLimit also covers bodies without Content-Length (chunked) and hosts without the feature.
                ctx.Request.EnableBuffering(bufferThreshold: MaxLoginBodyBytes, bufferLimit: MaxLoginBodyBytes);
                try
                {
                    if (HttpMethods.IsPost(method) && path.Equals(LoginPath, StringComparison.OrdinalIgnoreCase))
                    {
                        using var doc = await JsonDocument.ParseAsync(ctx.Request.Body);
                        if (doc.RootElement.ValueKind == JsonValueKind.Object
                            && doc.RootElement.TryGetProperty("login", out var login)
                            && login.ValueKind == JsonValueKind.String)
                        {
                            ctx.Items[LoginItemKey] = login.GetString();
                        }
                    }
                    else
                    {
                        // Read the whole (buffered) body now, so an oversized chunked body is refused here too.
                        await ctx.Request.Body.CopyToAsync(Stream.Null);
                    }
                }
                catch (JsonException) { }
                catch (Exception e) when (e is IOException or BadHttpRequestException)
                {
                    ctx.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                    return;
                }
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
        return ApiKeyFormat.TryGetPrefix(header[scheme.Length..].Trim(), out var prefix) ? prefix : null;
    }
}

/// <summary>
/// Per-IP fixed window (30 / min) counting failed ingest authentications. Expired windows are
/// swept at most once per window, so the map holds only IPs seen within the last minute.
/// </summary>
public sealed class FailedAuthLimiter(TimeProvider time)
{
    private const int Limit = 30;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    private readonly ConcurrentDictionary<string, (DateTimeOffset WindowStart, int Count)> _state = new();
    private long _nextSweepTicks;

    internal int TrackedCount => _state.Count;

    /// <summary>Records a failed auth; returns false when the IP has exceeded the limit.</summary>
    public bool TryConsumeFailedAuth(IPAddress? ip)
    {
        var key = ip?.ToString() ?? "unknown";
        var now = time.GetUtcNow();
        SweepExpired(now);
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

    private void SweepExpired(DateTimeOffset now)
    {
        var next = Interlocked.Read(ref _nextSweepTicks);
        if (now.UtcTicks < next
            || Interlocked.CompareExchange(ref _nextSweepTicks, (now + Window).UtcTicks, next) != next)
        {
            return;
        }
        foreach (var (key, e) in _state)
        {
            if (now - e.WindowStart >= Window)
            {
                _state.TryRemove(new KeyValuePair<string, (DateTimeOffset, int)>(key, e));
            }
        }
    }
}
