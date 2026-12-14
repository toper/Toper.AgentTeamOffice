using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>
/// Sends a full snapshot and the recent chat on connect; office deltas come from <see cref="OfficeBroadcaster"/>.
/// The only client-to-server call is <see cref="SendChat"/>.
/// </summary>
public sealed class OfficeHub(
    OfficeState state, UserDirectory users, OfficeBroadcaster broadcaster,
    ChatLog chat, AppDbContext db) : Hub
{
    public override async Task OnConnectedAsync()
    {
        // Serialized with broadcaster flushes: deltas reach this client strictly before or after its snapshot.
        await broadcaster.RunExclusiveAsync(async () =>
        {
            var (sessions, subagents) = state.Live();
            var (visibleUsers, deskCount) = users.Current;
            var snapshot = new OfficeSnapshot(
                deskCount,
                visibleUsers,
                sessions.Where(s => users.IsVisible(s.UserId)).ToList(),
                subagents.Where(s => users.IsVisible(s.UserId)).ToList());
            await Clients.Caller.SendAsync("snapshot", snapshot);
        }, Context.ConnectionAborted);
        await Clients.Caller.SendAsync("chatHistory", chat.Recent(), Context.ConnectionAborted);
        await base.OnConnectedAsync();
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        chat.Forget(ViewerKey);
        return base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Posts a chat message to everyone watching. Users write under their display name; the shared view-only
    /// account writes under <paramref name="nick"/> (or "Podgląd") marked as a guest. Throws HubException
    /// with a message for the user when the text is empty or the sender writes too fast.
    /// </summary>
    public async Task SendChat(string? text, string? nick = null)
    {
        var principal = Context.User!;
        string key, author, color;
        var guest = principal.IsInRole(ViewerAccount.Role);
        if (guest)
        {
            key = ViewerKey; // One shared account: limit each open page on its own.
            var cleanNick = ChatLog.CleanNick(nick);
            author = cleanNick.Length > 0 ? cleanNick : ViewerAccount.DisplayName;
            color = ViewerAccount.Color;
        }
        else
        {
            var id = int.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var user = await db.Users.AsNoTracking()
                .Where(u => u.Id == id)
                .Select(u => new { u.DisplayName, u.Color })
                .FirstOrDefaultAsync(Context.ConnectionAborted)
                ?? throw new HubException("Nie znaleziono konta.");
            key = $"user:{id}";
            author = user.DisplayName;
            color = user.Color;
        }

        var message = chat.TryAdd(key, author, color, guest, text, out var error)
            ?? throw new HubException(error);
        // Not the sender's token: leaving right after sending must not cut the delivery to everyone else.
        await Clients.All.SendAsync("chatMessage", message, CancellationToken.None);
    }

    private string ViewerKey => $"conn:{Context.ConnectionId}";
}
