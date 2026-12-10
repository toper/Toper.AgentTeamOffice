using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Toper.AgentTeamOffice.Web.Data;

public static class AdminSeeder
{
    public static async Task SeedAsync(AppDbContext db, OfficeOptions options, TimeProvider time)
    {
        if (string.IsNullOrEmpty(options.AdminLogin) || string.IsNullOrEmpty(options.AdminPassword)) return;
        if (await db.Users.AnyAsync()) return;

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
        admin.PasswordHash = new PasswordHasher<User>().HashPassword(admin, options.AdminPassword);
        db.Users.Add(admin);
        await db.SaveChangesAsync();
    }
}
