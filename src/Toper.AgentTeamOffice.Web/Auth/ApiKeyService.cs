using System.Collections.Concurrent;
using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Auth;

public sealed record ResolvedKey(int KeyId, int UserId, string Prefix);

/// <summary>Creates, resolves and revokes API keys. Singleton: holds the 30 s resolve cache.</summary>
public sealed class ApiKeyService(IServiceScopeFactory scopes, TimeProvider time, ILogger<ApiKeyService> logger)
{
    private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan LastUsedThrottle = TimeSpan.FromMinutes(1);
    private const string PrefixAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

    private readonly ConcurrentDictionary<string, CacheEntry> _cache = new();
    private long _generation; // bumped by Invalidate; a resolve that overlapped one is not cached
    private long _nextSweepTicks;

    internal int CacheCount => _cache.Count;

    /// <summary>Test hook: runs after the DB checks of a resolve, before LastUsedAt and the cache are written.</summary>
    internal Func<Task>? AfterDbChecksForTest { get; set; }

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
        SweepExpired(now);
        if (_cache.TryGetValue(hash, out var cached))
        {
            if (cached.ExpiresAt > now) return cached.Key;
            _cache.TryRemove(new KeyValuePair<string, CacheEntry>(hash, cached));
        }

        var generation = Interlocked.Read(ref _generation);
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var key = await db.ApiKeys.FirstOrDefaultAsync(k => k.Prefix == prefix && k.RevokedAt == null);
        if (key is null) return null;
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(key.Hash), Encoding.ASCII.GetBytes(hash)))
            return null;
        if (!await db.Users.AnyAsync(u => u.Id == key.UserId && u.IsActive)) return null;

        if (AfterDbChecksForTest is { } hook) await hook();

        if (key.LastUsedAt is null || now - key.LastUsedAt >= LastUsedThrottle)
            await TouchLastUsedAsync(db, key.Id, key.LastUsedAt, now);

        var resolved = new ResolvedKey(key.Id, key.UserId, key.Prefix);
        // Publish only if no Invalidate ran since the DB read; otherwise a key revoked in between
        // would stay cached (and usable) for the whole TTL.
        if (Interlocked.Read(ref _generation) == generation)
        {
            var entry = new CacheEntry(resolved, now + CacheTtl);
            _cache[hash] = entry;
            // An Invalidate racing with the write above may have missed the new entry.
            if (Interlocked.Read(ref _generation) != generation)
                _cache.TryRemove(new KeyValuePair<string, CacheEntry>(hash, entry));
        }
        return resolved;
    }

    /// <summary>
    /// Best-effort, compare-and-set write of LastUsedAt: only the resolve that still sees the value it
    /// read wins, so concurrent resolves produce a single write. Failures are logged, never thrown.
    /// </summary>
    private async Task TouchLastUsedAsync(AppDbContext db, int keyId, DateTimeOffset? observed, DateTimeOffset now)
    {
        try
        {
            await db.ApiKeys
                .Where(k => k.Id == keyId && k.LastUsedAt == observed)
                .ExecuteUpdateAsync(u => u.SetProperty(k => k.LastUsedAt, now));
        }
        catch (DbException ex)
        {
            logger.LogWarning(ex, "Updating LastUsedAt of API key {KeyId} failed", keyId);
        }
    }

    private void SweepExpired(DateTimeOffset now)
    {
        var next = Interlocked.Read(ref _nextSweepTicks);
        if (now.UtcTicks < next
            || Interlocked.CompareExchange(ref _nextSweepTicks, (now + CacheTtl).UtcTicks, next) != next)
        {
            return;
        }
        foreach (var entry in _cache)
        {
            if (entry.Value.ExpiresAt <= now) _cache.TryRemove(entry);
        }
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
        Interlocked.Increment(ref _generation);
        foreach (var (hash, entry) in _cache)
        {
            if (entry.Key.UserId == userId) _cache.TryRemove(hash, out _);
        }
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
