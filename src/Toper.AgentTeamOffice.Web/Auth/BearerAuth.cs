namespace Toper.AgentTeamOffice.Web.Auth;

/// <summary>API key authentication from <c>Authorization: Bearer &lt;key&gt;</c> (hook scripts and the plugin).</summary>
public static class BearerAuth
{
    private const string Scheme = "Bearer ";

    /// <summary>The active key from the header; null when it is missing, malformed, unknown, revoked or its user is blocked.</summary>
    public static async Task<ResolvedKey?> AuthenticateAsync(HttpContext ctx, ApiKeyService keys)
    {
        var header = ctx.Request.Headers.Authorization.ToString();
        if (!header.StartsWith(Scheme, StringComparison.OrdinalIgnoreCase)) return null;
        var token = header[Scheme.Length..].Trim();
        if (!ApiKeyFormat.TryGetPrefix(token, out _)) return null;
        return await keys.ResolveAsync(token);
    }
}
