using System.Text.Json;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Web.Ingest;

public static class IngestEndpoints
{
    private const int MaxBodyBytes = 64 * 1024;
    private const int MaxBatch = 50;
    private const int SupportedProtocol = 1;
    private const string BearerScheme = "Bearer ";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static IEndpointRouteBuilder MapIngestEndpoints(this IEndpointRouteBuilder app)
    {
        // Only one rate-limiting policy can be attached to an endpoint, so "ingest" (token bucket per key
        // prefix) is attached here, while the failed-auth limit (30 failed auths / min / IP) is enforced
        // in the handler: every 401 consumes a FailedAuthLimiter permit and answers 429 once exhausted.
        app.MapPost("/api/v1/events", HandleAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.Ingest);
        return app;
    }

    private static async Task<IResult> HandleAsync(
        HttpContext ctx,
        ApiKeyService keys,
        FailedAuthLimiter failedAuth,
        OfficeState office,
        IOfficeSink sink,
        TimeProvider time,
        IWebHostEnvironment env)
    {
        // The Bearer key must never travel in cleartext. Behind a TLS-terminating proxy the scheme comes from
        // X-Forwarded-Proto, honoured only from ATO_KNOWN_PROXIES (see Program.cs).
        if (!env.IsDevelopment() && !ctx.Request.IsHttps)
            return Results.BadRequest(new { error = "HTTPS wymagany" });

        var ip = ctx.Connection.RemoteIpAddress;
        if (failedAuth.IsBlocked(ip?.ToString() ?? "unknown"))
            return Results.StatusCode(StatusCodes.Status429TooManyRequests);

        var key = await AuthenticateAsync(ctx, keys);
        if (key is null)
        {
            return failedAuth.TryConsumeFailedAuth(ip)
                ? Results.Unauthorized()
                : Results.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        if (ctx.Request.ContentLength > MaxBodyBytes)
            return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        var body = await ReadBoundedAsync(ctx.Request.Body, ctx.RequestAborted);
        if (body is null) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);

        JsonDocument doc;
        try { doc = JsonDocument.Parse(body); }
        catch (JsonException) { return Results.BadRequest(); }

        using (doc)
        {
            var root = doc.RootElement;
            List<JsonElement> elements;
            switch (root.ValueKind)
            {
                case JsonValueKind.Object:
                    elements = [root];
                    break;
                case JsonValueKind.Array:
                    if (root.GetArrayLength() > MaxBatch) return Results.BadRequest();
                    elements = root.EnumerateArray().ToList();
                    break;
                default:
                    return Results.BadRequest();
            }

            var dtos = new List<HookEventDto>(elements.Count);
            foreach (var element in elements)
            {
                var dto = Deserialize(element);
                if (dto is not null) dtos.Add(dto);
            }

            if (dtos.Any(d => d.Protocol != SupportedProtocol))
                return Results.StatusCode(StatusCodes.Status426UpgradeRequired);

            var events = dtos.Select(EventSanitizer.Sanitize).OfType<HookEvent>().ToList();
            if (events.Count == 0) return Results.BadRequest();

            var now = time.GetUtcNow();
            var deltas = new List<OfficeDelta>();
            foreach (var e in events)
                deltas.AddRange(office.Apply(key.UserId, e, now));
            if (deltas.Count > 0) sink.Publish(deltas);
        }

        return Results.Accepted();
    }

    private static HookEventDto? Deserialize(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;
        try { return element.Deserialize<HookEventDto>(Json); }
        catch (JsonException) { return null; }
    }

    private static async Task<ResolvedKey?> AuthenticateAsync(HttpContext ctx, ApiKeyService keys)
    {
        var header = ctx.Request.Headers.Authorization.ToString();
        if (!header.StartsWith(BearerScheme, StringComparison.OrdinalIgnoreCase)) return null;
        var token = header[BearerScheme.Length..].Trim();
        if (!ApiKeyFormat.TryGetPrefix(token, out _)) return null;
        return await keys.ResolveAsync(token);
    }

    /// <summary>Reads at most <see cref="MaxBodyBytes"/>; returns null when the body is larger.</summary>
    private static async Task<byte[]?> ReadBoundedAsync(Stream stream, CancellationToken ct)
    {
        using var ms = new MemoryStream();
        var buffer = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            if (ms.Length + read > MaxBodyBytes) return null;
            ms.Write(buffer, 0, read);
        }
        return ms.ToArray();
    }
}
