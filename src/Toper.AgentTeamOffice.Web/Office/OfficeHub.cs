using Microsoft.AspNetCore.SignalR;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Server-to-client only hub: sends a full snapshot on connect, deltas come from <see cref="OfficeBroadcaster"/>.</summary>
public sealed class OfficeHub(OfficeState state, UserDirectory users, OfficeOptions options) : Hub
{
    public override async Task OnConnectedAsync()
    {
        var (sessions, subagents) = state.Live();
        var snapshot = new OfficeSnapshot(
            options.DeskCount,
            users.All,
            sessions.Where(s => users.IsVisible(s.UserId)).ToList(),
            subagents.Where(s => users.IsVisible(s.UserId)).ToList());
        await Clients.Caller.SendAsync("snapshot", snapshot);
        await base.OnConnectedAsync();
    }
}
