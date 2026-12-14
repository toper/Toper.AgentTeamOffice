using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

public static class DeskAllocator
{
    /// <summary>
    /// Lowest desk number not held by any account (active or not). There is always one: when every desk is
    /// taken it is the next number, and the office grows by a pair (<see cref="DeskPlan.CountFor"/>).
    /// </summary>
    public static async Task<int> LowestFreeAsync(AppDbContext db)
    {
        var taken = (await db.Users.AsNoTracking()
            .Where(u => u.Desk != null)
            .Select(u => u.Desk!.Value)
            .ToListAsync()).ToHashSet();
        var desk = 1;
        while (taken.Contains(desk)) desk++;
        return desk;
    }
}

/// <summary>How many desks the office has: it grows with the accounts that hold desks.</summary>
public static class DeskPlan
{
    /// <summary>Desks of an empty office: four back-to-back pairs.</summary>
    public const int MinDesks = 8;

    /// <summary>Highest desk number an admin may assign: the desks there are plus one more pair.</summary>
    public static int AssignableFor(int deskCount) => deskCount + 2;

    /// <summary>
    /// Desks needed for <paramref name="highestDesk"/> (the highest number held by any account, 0 when none):
    /// whole pairs, at least <see cref="MinDesks"/>.
    /// </summary>
    public static int CountFor(int highestDesk) => Math.Max(MinDesks, (Math.Max(0, highestDesk) + 1) / 2 * 2);
}
