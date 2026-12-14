using Microsoft.EntityFrameworkCore;

namespace Toper.AgentTeamOffice.Web.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public const string FileName = "agentteamoffice.db";

    public DbSet<User> Users => Set<User>();
    public DbSet<ApiKey> ApiKeys => Set<ApiKey>();

    public static string ConnectionString(string dataDir) =>
        $"Data Source={Path.Combine(dataDir, FileName)}";

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>(e =>
        {
            e.Property(u => u.Login).UseCollation("NOCASE").HasMaxLength(64);
            e.HasIndex(u => u.Login).IsUnique();
            e.Property(u => u.DisplayName).HasMaxLength(100);
            e.Property(u => u.Color).HasMaxLength(7);
            e.Property(u => u.Character).HasMaxLength(Office.Characters.MaxLength);
            e.Property(u => u.SecurityStamp).HasMaxLength(64);
            e.HasIndex(u => u.Desk).IsUnique().HasFilter("\"Desk\" IS NOT NULL");
        });

        b.Entity<ApiKey>(e =>
        {
            e.Property(k => k.Name).HasMaxLength(100);
            e.Property(k => k.Prefix).HasMaxLength(8);
            e.HasIndex(k => k.Prefix).IsUnique();
            e.HasOne<User>().WithMany().HasForeignKey(k => k.UserId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}

/// <summary>Used only by <c>dotnet ef</c> tooling.</summary>
public sealed class AppDbContextDesignTimeFactory : Microsoft.EntityFrameworkCore.Design.IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(AppDbContext.ConnectionString(Path.GetTempPath()))
            .Options);
}
