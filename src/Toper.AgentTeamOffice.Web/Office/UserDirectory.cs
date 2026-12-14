using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Active users that have a desk assigned (the only ones shown in the office).</summary>
public sealed class UserDirectory(IServiceScopeFactory scopes)
{
    private sealed record Snapshot(IReadOnlyList<UserView> Users, HashSet<int> Ids);

    private readonly SemaphoreSlim _reloadGate = new(1, 1);
    private volatile Snapshot _snapshot = new([], []);

    public IReadOnlyList<UserView> All => _snapshot.Users;

    public bool IsVisible(int userId) => _snapshot.Ids.Contains(userId);

    public UserView? Find(int userId) => _snapshot.Users.FirstOrDefault(u => u.Id == userId);

    public async Task ReloadAsync()
    {
        await _reloadGate.WaitAsync();
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var users = await db.Users.AsNoTracking()
                .Where(u => u.IsActive && u.Desk != null)
                .OrderBy(u => u.Id)
                .Select(u => new UserView(u.Id, u.DisplayName, u.Color, u.Desk, u.Character))
                .ToListAsync();
            _snapshot = new Snapshot(users, users.Select(u => u.Id).ToHashSet());
        }
        finally
        {
            _reloadGate.Release();
        }
    }
}
