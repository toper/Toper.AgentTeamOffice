using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Tests;

public class ApiKeyTests
{
    private static (TestApp App, ApiKeyService Keys, int UserId) Setup()
    {
        var app = TestUsers.NewApp();
        _ = app.Server; // start host (migrate + seed admin)
        var keys = app.Services.GetRequiredService<ApiKeyService>();
        return (app, keys, TestUsers.AdminId(app));
    }

    [Fact]
    public async Task Created_key_resolves_to_user()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;

        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        var resolved = await keys.ResolveAsync(plaintext);

        Assert.Matches("^ato_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$", plaintext);
        Assert.NotNull(resolved);
        Assert.Equal(new ResolvedKey(entity.Id, userId, entity.Prefix), resolved);
    }

    [Fact]
    public async Task Hash_is_stored_not_plaintext()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;

        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");

        using var scope = app.Services.CreateScope();
        var stored = await scope.ServiceProvider.GetRequiredService<AppDbContext>()
            .ApiKeys.AsNoTracking().SingleAsync(k => k.Id == entity.Id);
        Assert.Equal(ApiKeyService.Hash(plaintext), stored.Hash);
        Assert.Matches("^[0-9a-f]{64}$", stored.Hash);
        Assert.DoesNotContain(plaintext, new[] { stored.Name, stored.Prefix, stored.Hash });
    }

    [Fact]
    public async Task Revoked_key_does_not_resolve()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        Assert.NotNull(await keys.ResolveAsync(plaintext)); // populates the cache

        await keys.RevokeAsync(entity.Id);

        Assert.Null(await keys.ResolveAsync(plaintext));
    }

    [Fact]
    public async Task RevokeAllForUser_revokes_every_key()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (_, first) = await keys.CreateAsync(userId, "a");
        var (_, second) = await keys.CreateAsync(userId, "b");
        Assert.NotNull(await keys.ResolveAsync(first));

        await keys.RevokeAllForUserAsync(userId);

        Assert.Null(await keys.ResolveAsync(first));
        Assert.Null(await keys.ResolveAsync(second));
    }

    [Fact]
    public async Task Key_of_inactive_user_does_not_resolve()
    {
        var (app, keys, _) = Setup();
        using var _ = app;
        var otherId = await TestUsers.AddUserAsync(app, "ewa", "Haslo123456", isActive: false);
        var (_, plaintext) = await keys.CreateAsync(otherId, "ewa-key");

        Assert.Null(await keys.ResolveAsync(plaintext));
    }

    [Theory]
    [InlineData("abc")]
    [InlineData("ato__x")]
    [InlineData("")]
    [InlineData("ato_ABCDEFGH_secret")]
    public async Task Malformed_key_returns_null(string key)
    {
        var (app, keys, _) = Setup();
        using var _ = app;

        Assert.Null(await keys.ResolveAsync(key));
    }

    [Fact]
    public async Task Unknown_key_and_wrong_secret_return_null()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");

        Assert.Null(await keys.ResolveAsync("ato_zzzzzzzz_whatever"));
        Assert.Null(await keys.ResolveAsync($"ato_{entity.Prefix}_wrong"));
        Assert.Null(await keys.ResolveAsync(plaintext + "x"));
    }

    [Fact]
    public async Task LastUsedAt_is_updated_at_most_once_per_minute()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");

        async Task<DateTimeOffset?> LastUsed()
        {
            using var scope = app.Services.CreateScope();
            return (await scope.ServiceProvider.GetRequiredService<AppDbContext>()
                .ApiKeys.AsNoTracking().SingleAsync(k => k.Id == entity.Id)).LastUsedAt;
        }

        Assert.Null(await LastUsed());
        await keys.ResolveAsync(plaintext);
        var first = await LastUsed();
        Assert.Equal(app.Time.GetUtcNow(), first);

        app.Time.Advance(TimeSpan.FromSeconds(40)); // cache expired, throttle not yet
        await keys.ResolveAsync(plaintext);
        Assert.Equal(first, await LastUsed());

        app.Time.Advance(TimeSpan.FromSeconds(30)); // 70 s since the last write
        await keys.ResolveAsync(plaintext);
        Assert.Equal(app.Time.GetUtcNow(), await LastUsed());
    }

    [Fact]
    public async Task Resolution_is_cached_for_30_seconds_and_invalidated_per_user()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        Assert.NotNull(await keys.ResolveAsync(plaintext));

        // Revoke directly in the DB, bypassing the service: the cache still answers.
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.ApiKeys.SingleAsync(k => k.Id == entity.Id)).RevokedAt = app.Time.GetUtcNow();
            await db.SaveChangesAsync();
        }
        Assert.NotNull(await keys.ResolveAsync(plaintext));

        keys.Invalidate(userId);
        Assert.Null(await keys.ResolveAsync(plaintext));
    }

    [Fact]
    public async Task Cache_expires_after_30_seconds()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        Assert.NotNull(await keys.ResolveAsync(plaintext));
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.ApiKeys.SingleAsync(k => k.Id == entity.Id)).RevokedAt = app.Time.GetUtcNow();
            await db.SaveChangesAsync();
        }

        app.Time.Advance(TimeSpan.FromSeconds(31));

        Assert.Null(await keys.ResolveAsync(plaintext));
    }

    [Fact]
    public async Task Revocation_during_resolve_is_not_cached()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        keys.AfterDbChecksForTest = async () =>
        {
            keys.AfterDbChecksForTest = null;
            await keys.RevokeAsync(entity.Id); // revoke + invalidate between DB read and cache publish
        };

        Assert.NotNull(await keys.ResolveAsync(plaintext)); // valid when it was read

        Assert.Null(await keys.ResolveAsync(plaintext)); // the stale result must not have been cached
    }

    [Fact]
    public async Task Expired_cache_entries_are_evicted()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var (_, first) = await keys.CreateAsync(userId, "a");
        var (_, second) = await keys.CreateAsync(userId, "b");
        await keys.ResolveAsync(first);
        await keys.ResolveAsync(second);
        Assert.Equal(2, keys.CacheCount);

        app.Time.Advance(TimeSpan.FromSeconds(31));
        Assert.Null(await keys.ResolveAsync("ato_zzzzzzzz_" + new string('x', 43)));

        Assert.Equal(0, keys.CacheCount);
    }

    [Fact]
    public async Task Concurrent_resolves_write_LastUsedAt_once()
    {
        var (app, keys, userId) = Setup();
        using var _ = app;
        var other = ActivatorUtilities.CreateInstance<ApiKeyService>(app.Services); // separate cache, same DB
        var (entity, plaintext) = await keys.CreateAsync(userId, "laptop");
        var firstReadAt = app.Time.GetUtcNow();
        keys.AfterDbChecksForTest = async () =>
        {
            keys.AfterDbChecksForTest = null;
            app.Time.Advance(TimeSpan.FromSeconds(1));
            Assert.NotNull(await other.ResolveAsync(plaintext)); // wins the race and writes LastUsedAt
        };

        Assert.NotNull(await keys.ResolveAsync(plaintext));

        using var scope = app.Services.CreateScope();
        var lastUsed = (await scope.ServiceProvider.GetRequiredService<AppDbContext>()
            .ApiKeys.AsNoTracking().SingleAsync(k => k.Id == entity.Id)).LastUsedAt;
        Assert.Equal(firstReadAt + TimeSpan.FromSeconds(1), lastUsed); // the slower resolve did not overwrite it
    }
}
