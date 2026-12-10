using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Active users that have a desk assigned (the only ones shown in the office).</summary>
public sealed class UserDirectory(IServiceScopeFactory scopes)
{
    private volatile IReadOnlyList<UserView> _users = [];
    private volatile HashSet<int> _ids = [];

    public IReadOnlyList<UserView> All => _users;

    public bool IsVisible(int userId) => _ids.Contains(userId);

    public async Task ReloadAsync()
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var users = await db.Users.AsNoTracking()
            .Where(u => u.IsActive && u.Desk != null)
            .OrderBy(u => u.Id)
            .Select(u => new UserView(u.Id, u.DisplayName, u.Color, u.Desk))
            .ToListAsync();
        _ids = users.Select(u => u.Id).ToHashSet();
        _users = users;
    }
}
