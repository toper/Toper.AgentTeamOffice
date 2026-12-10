namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>Every 15 s expires stale sessions/subagents and publishes the resulting deltas.</summary>
public sealed class ExpiryService(
    OfficeState state,
    Ingest.IOfficeSink sink,
    TimeProvider time,
    ILogger<ExpiryService> logger) : BackgroundService
{
    public static readonly TimeSpan Period = TimeSpan.FromSeconds(15);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Period, time);
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try { sink.Publish(state.Expire(time.GetUtcNow())); }
                catch (Exception ex) { logger.LogError(ex, "Expiring office state failed"); }
            }
        }
        catch (OperationCanceledException) { }
    }
}
