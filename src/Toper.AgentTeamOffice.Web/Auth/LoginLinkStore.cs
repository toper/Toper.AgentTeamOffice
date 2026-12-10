using System.Buffers.Text;
using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace Toper.AgentTeamOffice.Web.Auth;

/// <summary>
/// One-time login link tokens, kept in memory only (a restart invalidates them). Singleton.
/// A token is redeemed at most once and only within <see cref="Lifetime"/> of being issued.
/// </summary>
public sealed class LoginLinkStore(TimeProvider time)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(2);

    private readonly ConcurrentDictionary<string, (int UserId, DateTimeOffset ExpiresAt)> _tokens = new(StringComparer.Ordinal);

    /// <summary>A new token (base64url of 32 random bytes) for <paramref name="userId"/>.</summary>
    public string Issue(int userId)
    {
        RemoveExpired();
        var token = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        _tokens[token] = (userId, time.GetUtcNow() + Lifetime);
        return token;
    }

    /// <summary>The token's user id, or null when it is unknown, already used or expired. Consumes the token.</summary>
    public int? Redeem(string? token)
    {
        RemoveExpired();
        if (string.IsNullOrEmpty(token) || !_tokens.TryRemove(token, out var entry)) return null;
        return entry.ExpiresAt > time.GetUtcNow() ? entry.UserId : null;
    }

    private void RemoveExpired()
    {
        var now = time.GetUtcNow();
        foreach (var (token, entry) in _tokens)
        {
            if (entry.ExpiresAt <= now) _tokens.TryRemove(token, out _);
        }
    }
}
