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
    private List<OfficeDelta> _buffer = [];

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
                _ => throw new ArgumentOutOfRangeException(nameof(deltas), delta, "Unknown delta"),
            }] = delta;
        }
        return latest.Values.OrderBy(Rank).ToList();

        static int Rank(OfficeDelta d) => d switch
        {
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

    public async Task FlushAsync(CancellationToken ct = default)
    {
        List<OfficeDelta> batch;
        lock (_gate)
        {
            if (_buffer.Count == 0) return;
            batch = _buffer;
            _buffer = [];
        }

        foreach (var delta in Coalesce(batch))
        {
            if (!IsVisible(delta)) continue;
            await hub.Clients.All.SendAsync(delta.Kind, Payload(delta), ct);
        }
    }

    // Removals are always forwarded (removing something a client never had is harmless).
    private bool IsVisible(OfficeDelta delta) => delta switch
    {
        SessionUpdated d => users.IsVisible(d.Session.UserId),
        SubagentUpdated d => users.IsVisible(d.Subagent.UserId),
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
        _ => throw new ArgumentOutOfRangeException(nameof(delta), delta, "Unknown delta"),
    };
}
