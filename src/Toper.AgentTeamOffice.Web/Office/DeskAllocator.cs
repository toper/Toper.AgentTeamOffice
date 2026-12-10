using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

public static class DeskAllocator
{
    /// <summary>Lowest desk number 1..<paramref name="deskCount"/> not held by any account (active or not); null when all are taken.</summary>
    public static async Task<int?> LowestFreeAsync(AppDbContext db, int deskCount)
    {
        var taken = (await db.Users.AsNoTracking()
            .Where(u => u.Desk != null)
            .Select(u => u.Desk!.Value)
            .ToListAsync()).ToHashSet();
        for (var desk = 1; desk <= deskCount; desk++)
        {
            if (!taken.Contains(desk)) return desk;
        }
        return null;
    }
}
