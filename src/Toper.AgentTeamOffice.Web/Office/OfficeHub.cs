using Microsoft.AspNetCore.SignalR;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Server-to-client only hub: sends a full snapshot on connect, deltas come from <see cref="OfficeBroadcaster"/>.</summary>
public sealed class OfficeHub(
    OfficeState state, UserDirectory users, OfficeOptions options, OfficeBroadcaster broadcaster) : Hub
{
    public override async Task OnConnectedAsync()
    {
        // Serialized with broadcaster flushes: deltas reach this client strictly before or after its snapshot.
        await broadcaster.RunExclusiveAsync(async () =>
        {
            var (sessions, subagents) = state.Live();
            var snapshot = new OfficeSnapshot(
                options.DeskCount,
                users.All,
                sessions.Where(s => users.IsVisible(s.UserId)).ToList(),
                subagents.Where(s => users.IsVisible(s.UserId)).ToList());
            await Clients.Caller.SendAsync("snapshot", snapshot);
        }, Context.ConnectionAborted);
        await base.OnConnectedAsync();
    }
}
