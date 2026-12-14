using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>
/// Active users that have a desk assigned (the only ones shown in the office), and the number of desks:
/// enough for every desk held by an account, active or not (<see cref="DeskPlan.CountFor"/>).
/// </summary>
public sealed class UserDirectory(IServiceScopeFactory scopes)
{
    private sealed record Snapshot(IReadOnlyList<UserView> Users, HashSet<int> Ids, int DeskCount);

    private readonly SemaphoreSlim _reloadGate = new(1, 1);
    private volatile Snapshot _snapshot = new([], [], DeskPlan.MinDesks);

    public IReadOnlyList<UserView> All => _snapshot.Users;

    public int DeskCount => _snapshot.DeskCount;

    /// <summary>Users and desk count from one load, consistent with each other (for snapshots).</summary>
    public (IReadOnlyList<UserView> Users, int DeskCount) Current
    {
        get
        {
            var snapshot = _snapshot;
            return (snapshot.Users, snapshot.DeskCount);
        }
    }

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
            var highestDesk = await db.Users.MaxAsync(u => u.Desk) ?? 0;
            _snapshot = new Snapshot(users, users.Select(u => u.Id).ToHashSet(), DeskPlan.CountFor(highestDesk));
        }
        finally
        {
            _reloadGate.Release();
        }
    }
}
