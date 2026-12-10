using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Profile;

namespace Toper.AgentTeamOffice.Web.Data;

public static class AdminSeeder
{
    /// <summary>
    /// Creates the first admin from ATO_ADMIN_LOGIN / ATO_ADMIN_PASSWORD when the database has no users.
    /// The password length is checked only then, so an already seeded deployment always starts.
    /// </summary>
    public static async Task SeedAsync(AppDbContext db, OfficeOptions options, TimeProvider time, IPasswordHasher<User> hasher)
    {
        if (string.IsNullOrEmpty(options.AdminLogin) || string.IsNullOrEmpty(options.AdminPassword)) return;
        if (await db.Users.AnyAsync()) return;
        if (options.AdminPassword.Length < ProfileEndpoints.MinPasswordLength)
            throw new InvalidOperationException(
                $"ATO_ADMIN_PASSWORD must have at least {ProfileEndpoints.MinPasswordLength} characters (the first admin is created from it).");

        var admin = new User
        {
            Login = options.AdminLogin,
            DisplayName = options.AdminLogin,
            Color = "#2C7BE5",
            Desk = null,
            IsAdmin = true,
            IsActive = true,
            CreatedAt = time.GetUtcNow(),
        };
        admin.PasswordHash = hasher.HashPassword(admin, options.AdminPassword);
        db.Users.Add(admin);
        await db.SaveChangesAsync();
    }
}
