using Microsoft.AspNetCore.SignalR;
using Toper.AgentTeamOffice.Web.Ingest;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>
/// Buffers deltas and every <see cref="Window"/> sends them coalesced to all clients
/// (last delta per family and key wins; a removal supersedes an update).
/// </summary>
public sealed class OfficeBroadcaster(
    IHubContext<OfficeHub> hub,
    UserDirectory users,
    TimeProvider time,
    ILogger<OfficeBroadcaster> logger) : BackgroundService, IOfficeSink
{
    public static readonly TimeSpan Window = TimeSpan.FromMilliseconds(100);

    private readonly object _gate = new();
    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private List<OfficeDelta> _buffer = [];
    // Desk count last broadcast; starts at the directory's count before its first load. Clients that connect
    // get the current count in their snapshot, so only changes need a delta (repeating one is harmless).
    private int _sentDeskCount = DeskPlan.MinDesks;

    public void Publish(IReadOnlyList<OfficeDelta> deltas)
    {
        if (deltas.Count == 0) return;
        lock (_gate) _buffer.AddRange(deltas);
    }

    /// <summary>
    /// Last delta per (family, key) wins. Output order keeps references valid for clients:
    /// users, sessions, subagents (updates), then subagent removals, session removals, user removals.
    /// </summary>
    public static IReadOnlyList<OfficeDelta> Coalesce(IEnumerable<OfficeDelta> deltas)
    {
        var latest = new Dictionary<(string Family, string Key), OfficeDelta>();
        foreach (var delta in deltas)
        {
            latest[delta switch
            {
                SessionUpdated d => ("session", d.Session.Key),
                SessionRemoved d => ("session", d.Key),
                SubagentUpdated d => ("subagent", d.Subagent.Key),
                SubagentRemoved d => ("subagent", d.Key),
                UserUpdated d => ("user", d.User.Id.ToString()),
                UserRemoved d => ("user", d.UserId.ToString()),
                DeskCountChanged => ("desks", ""),
                _ => throw new ArgumentOutOfRangeException(nameof(deltas), delta, "Unknown delta"),
            }] = delta;
        }
        return latest.Values.OrderBy(Rank).ToList();

        // The room is rebuilt first, so the desks of the users that follow exist.
        static int Rank(OfficeDelta d) => d switch
        {
            DeskCountChanged => -1,
            UserUpdated => 0,
            SessionUpdated => 1,
            SubagentUpdated => 2,
            SubagentRemoved => 3,
            SessionRemoved => 4,
            _ => 5,
        };
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Window, time);
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try { await FlushAsync(stoppingToken); }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogError(ex, "Broadcasting office deltas failed");
                }
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>
    /// Runs <paramref name="action"/> while no flush is in progress (and blocks flushes until it ends).
    /// The hub builds and sends its snapshot inside it, so a client never gets a delta older than its
    /// snapshot after it, nor a newer one before it.
    /// </summary>
    public async Task RunExclusiveAsync(Func<Task> action, CancellationToken ct = default)
    {
        await _sendLock.WaitAsync(ct);
        try { await action(); }
        finally { _sendLock.Release(); }
    }

    public Task FlushAsync(CancellationToken ct = default) => RunExclusiveAsync(() => SendBufferedAsync(ct), ct);

    private async Task SendBufferedAsync(CancellationToken ct)
    {
        List<OfficeDelta> batch;
        lock (_gate)
        {
            // Read under the gate: whoever buffered a user delta reloaded the directory first, so the count
            // read here already includes that user's desk and goes out in the same batch, ahead of it.
            var deskCount = users.DeskCount;
            if (deskCount != _sentDeskCount) _buffer.Add(new DeskCountChanged(deskCount));
            if (_buffer.Count == 0) return;
            batch = _buffer;
            _buffer = [];
        }

        var pending = Coalesce(batch);
        for (var i = 0; i < pending.Count; i++)
        {
            var delta = pending[i];
            if (!IsVisible(delta)) continue;
            try
            {
                await hub.Clients.All.SendAsync(delta.Kind, Payload(delta), ct);
                if (delta is DeskCountChanged desks) _sentDeskCount = desks.DeskCount;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // Put the unsent deltas back in front of anything published meanwhile, so newer
                // deltas still win when the next tick coalesces.
                logger.LogError(ex, "Broadcasting office deltas failed; {Count} delta(s) re-queued", pending.Count - i);
                lock (_gate) _buffer.InsertRange(0, pending.Skip(i));
                return;
            }
        }
    }

    // Removals are always forwarded (removing something a client never had is harmless).
    private bool IsVisible(OfficeDelta delta) => delta switch
    {
        SessionUpdated d => users.IsVisible(d.Session.UserId),
        SubagentUpdated d => users.IsVisible(d.Subagent.UserId),
        UserUpdated d => users.IsVisible(d.User.Id),
        _ => true,
    };

    // Concrete payloads: serializing the abstract OfficeDelta would only emit Kind.
    private static object Payload(OfficeDelta delta) => delta switch
    {
        SessionUpdated d => d.Session,
        SessionRemoved d => new { key = d.Key },
        SubagentUpdated d => d.Subagent,
        SubagentRemoved d => new { key = d.Key },
        UserUpdated d => d.User,
        UserRemoved d => new { userId = d.UserId },
        DeskCountChanged d => new { deskCount = d.DeskCount },
        _ => throw new ArgumentOutOfRangeException(nameof(delta), delta, "Unknown delta"),
    };
}
