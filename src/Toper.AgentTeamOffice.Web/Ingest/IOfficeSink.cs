using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Web.Ingest;

/// <summary>Receives the deltas produced by ingest (broadcast to clients).</summary>
public interface IOfficeSink
{
    void Publish(IReadOnlyList<OfficeDelta> deltas);
}

public sealed class NoOpOfficeSink : IOfficeSink
{
    public void Publish(IReadOnlyList<OfficeDelta> deltas) { }
}
