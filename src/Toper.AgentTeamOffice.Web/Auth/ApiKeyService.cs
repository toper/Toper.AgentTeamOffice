using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Auth;

public sealed record ResolvedKey(int KeyId, int UserId, string Prefix);

/// <summary>Creates, resolves and revokes API keys. Singleton: holds the 30 s resolve cache.</summary>
public sealed class ApiKeyService(IServiceScopeFactory scopes, TimeProvider time)
{
    private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan LastUsedThrottle = TimeSpan.FromMinutes(1);
    private const string PrefixAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

    private readonly ConcurrentDictionary<string, CacheEntry> _cache = new();

    private sealed record CacheEntry(ResolvedKey Key, DateTimeOffset ExpiresAt);

    public static string Hash(string plaintext) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(plaintext)));

    public async Task<(ApiKey Entity, string Plaintext)> CreateAsync(int userId, string name)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        while (true)
        {
            var prefix = RandomNumberGenerator.GetString(PrefixAlphabet, ApiKeyFormat.PrefixLength);
            if (await db.ApiKeys.AnyAsync(k => k.Prefix == prefix)) continue;

            var secret = Base64Url(RandomNumberGenerator.GetBytes(32));
            var plaintext = $"{ApiKeyFormat.Scheme}{prefix}_{secret}";
            var entity = new ApiKey
            {
                UserId = userId,
                Name = name,
                Prefix = prefix,
                Hash = Hash(plaintext),
                CreatedAt = time.GetUtcNow(),
            };
            db.ApiKeys.Add(entity);
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // Possibly lost a race for the same prefix: drop the entity and retry with a new one,
                // otherwise (unrelated failure) rethrow.
                db.Entry(entity).State = EntityState.Detached;
                if (await db.ApiKeys.AsNoTracking().AnyAsync(k => k.Prefix == prefix)) continue;
                throw;
            }
            return (entity, plaintext);
        }
    }

    public async Task<ResolvedKey?> ResolveAsync(string plaintext)
    {
        if (!ApiKeyFormat.TryGetPrefix(plaintext, out var prefix)) return null;

        var hash = Hash(plaintext);
        var now = time.GetUtcNow();
        if (_cache.TryGetValue(hash, out var cached))
        {
            if (cached.ExpiresAt > now) return cached.Key;
            _cache.TryRemove(hash, out _);
        }

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var key = await db.ApiKeys.FirstOrDefaultAsync(k => k.Prefix == prefix && k.RevokedAt == null);
        if (key is null) return null;
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(key.Hash), Encoding.ASCII.GetBytes(hash)))
            return null;
        if (!await db.Users.AnyAsync(u => u.Id == key.UserId && u.IsActive)) return null;

        if (key.LastUsedAt is null || now - key.LastUsedAt >= LastUsedThrottle)
        {
            key.LastUsedAt = now;
            await db.SaveChangesAsync();
        }

        var resolved = new ResolvedKey(key.Id, key.UserId, key.Prefix);
        _cache[hash] = new CacheEntry(resolved, now + CacheTtl);
        return resolved;
    }

    public async Task RevokeAsync(int keyId)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var key = await db.ApiKeys.FirstOrDefaultAsync(k => k.Id == keyId);
        if (key is null) return;
        key.RevokedAt ??= time.GetUtcNow();
        await db.SaveChangesAsync();
        Invalidate(key.UserId);
    }

    public async Task RevokeAllForUserAsync(int userId)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = time.GetUtcNow();
        foreach (var key in await db.ApiKeys.Where(k => k.UserId == userId && k.RevokedAt == null).ToListAsync())
            key.RevokedAt = now;
        await db.SaveChangesAsync();
        Invalidate(userId);
    }

    /// <summary>Drops cached resolutions of the user's keys (call after revoking or deactivating).</summary>
    public void Invalidate(int userId)
    {
        foreach (var (hash, entry) in _cache)
        {
            if (entry.Key.UserId == userId) _cache.TryRemove(hash, out _);
        }
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
