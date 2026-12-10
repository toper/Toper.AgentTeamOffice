using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Web.Plugin;

public enum EnrollStatus { Created, KeyAdded, NameTaken, Blocked }

public sealed record EnrollOutcome(EnrollStatus Status, string? Key = null, string? DisplayName = null, int? Desk = null);

/// <summary>
/// Plugin accounts: enrollment by display name. Singleton; a gate serializes the name lookup and the account
/// creation, so two enrollments with the same name cannot create two accounts.
/// </summary>
public sealed class PluginAccountService(
    IServiceScopeFactory scopes, ApiKeyService keys, UserDirectory directory, IOfficeSink sink, OfficeOptions options, TimeProvider time)
{
    private const int MaxKeyNameLength = 40;
    private const string DefaultKeyName = "plugin";
    private const string LoginAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

    // Mid-tone colors that stay readable on both the light and the dark theme.
    private static readonly string[] Palette =
    [
        "#2C7BE5", "#E5533D", "#2FA36B", "#D9822B", "#8E5CD9",
        "#D6457F", "#1F9FB4", "#B8962E", "#5C6BC0", "#6D8F3A",
    ];

    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <param name="name">Normalized name (<see cref="PluginNames.TryNormalize"/>).</param>
    /// <param name="key">Its identity key.</param>
    /// <param name="machine">Label of the computer; becomes the API key's name.</param>
    public async Task<EnrollOutcome> EnrollAsync(string name, string key, string? machine)
    {
        await _gate.WaitAsync();
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            var matches = await PluginNames.FindByKeyAsync(db, key);
            // Password accounts and admins (active or not) are never reachable through enrollment.
            if (matches.Any(u => !u.IsPluginAccount)) return new EnrollOutcome(EnrollStatus.NameTaken);

            if (matches.OrderBy(u => u.Id).FirstOrDefault() is { } existing)
            {
                if (!existing.IsActive) return new EnrollOutcome(EnrollStatus.Blocked);
                var (_, added) = await keys.CreateAsync(existing.Id, KeyName(machine));
                return new EnrollOutcome(EnrollStatus.KeyAdded, added, existing.DisplayName, existing.Desk);
            }

            var user = new User
            {
                Login = NewLogin(),
                DisplayName = name,
                PasswordHash = "",
                IsPluginAccount = true,
                Color = Palette[await db.Users.CountAsync() % Palette.Length],
                Desk = await DeskAllocator.LowestFreeAsync(db, options.DeskCount),
                IsAdmin = false,
                IsActive = true,
                CreatedAt = time.GetUtcNow(),
            };
            db.Users.Add(user);
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // An admin may have taken the desk in the meantime: retry once with a fresh desk (and login).
                user.Desk = await DeskAllocator.LowestFreeAsync(db, options.DeskCount);
                user.Login = NewLogin();
                await db.SaveChangesAsync();
            }

            var (_, plaintext) = await keys.CreateAsync(user.Id, KeyName(machine));
            await directory.ReloadAsync();
            if (directory.Find(user.Id) is { } view) sink.Publish([new UserUpdated(view)]);
            return new EnrollOutcome(EnrollStatus.Created, plaintext, user.DisplayName, user.Desk);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>API key name from the machine label: control characters removed, trimmed, at most 40 characters; empty → "plugin".</summary>
    public static string KeyName(string? machine)
    {
        var name = new string((machine ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (name.Length > MaxKeyNameLength)
        {
            var cut = char.IsHighSurrogate(name[MaxKeyNameLength - 1]) ? MaxKeyNameLength - 1 : MaxKeyNameLength;
            name = name[..cut].TrimEnd();
        }
        return name.Length == 0 ? DefaultKeyName : name;
    }

    private static string NewLogin() => "plugin-" + RandomNumberGenerator.GetString(LoginAlphabet, 12);
}
