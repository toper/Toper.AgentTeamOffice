using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class BroadcasterTests
{
    private static readonly DateTimeOffset T = new(2026, 12, 10, 10, 0, 0, TimeSpan.Zero);

    private static SessionView Session(string state) => new("1:s", 1, "s", "app", null, null, state, T);
    private static SubagentView Sub(string state) => new("1:s:a", "1:s", 1, "a", null, state, T);

    [Fact]
    public void Coalesces_updates_for_same_key()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SessionUpdated(Session(ActorState.Thinking)),
            new SessionUpdated(Session(ActorState.Library)),
            new SessionUpdated(Session(ActorState.Computer)),
        ]);

        var only = Assert.IsType<SessionUpdated>(Assert.Single(result));
        Assert.Equal(ActorState.Computer, only.Session.State);
    }

    [Fact]
    public void Removed_supersedes_updated()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SessionUpdated(Session(ActorState.Thinking)),
            new SessionRemoved("1:s"),
        ]);

        var only = Assert.IsType<SessionRemoved>(Assert.Single(result));
        Assert.Equal("1:s", only.Key);
    }

    [Fact]
    public void Session_updates_precede_subagent_updates_and_subagent_removals_precede_session_removals()
    {
        var result = OfficeBroadcaster.Coalesce([
            new SubagentUpdated(Sub(ActorState.Thinking)),
            new SessionRemoved("2:x"),
            new SubagentRemoved("2:x:b"),
            new SessionUpdated(Session(ActorState.Thinking)),
        ]);

        Assert.Equal(
            ["sessionUpdated", "subagentUpdated", "subagentRemoved", "sessionRemoved"],
            result.Select(d => d.Kind).ToArray());
    }

    private static OfficeBroadcaster Broadcaster(FakeHubContext hub) =>
        new(hub, new UserDirectory(null!), new FakeTimeProvider(T), NullLogger<OfficeBroadcaster>.Instance);

    [Fact]
    public async Task UserUpdated_of_invisible_user_is_not_broadcast_but_removal_is()
    {
        var hub = new FakeHubContext();
        var broadcaster = Broadcaster(hub); // empty directory: nobody is visible
        broadcaster.Publish([new UserUpdated(new UserView(7, "Ala", "#ff0000", null)), new UserRemoved(8)]);

        await broadcaster.FlushAsync();

        Assert.Equal(["userRemoved"], hub.Sent.Select(s => s.Method).ToArray());
    }

    [Fact]
    public async Task Failed_send_requeues_unsent_deltas_for_the_next_flush()
    {
        var hub = new FakeHubContext { FailuresLeft = 1 };
        var broadcaster = Broadcaster(hub);
        broadcaster.Publish([new SessionRemoved("1:a"), new SessionRemoved("1:b")]);

        await broadcaster.FlushAsync(); // first send throws
        Assert.Empty(hub.Sent);

        await broadcaster.FlushAsync();
        Assert.Equal(2, hub.Sent.Count);
    }

    [Fact]
    public async Task Flush_waits_for_an_exclusive_section()
    {
        var hub = new FakeHubContext();
        var broadcaster = Broadcaster(hub);
        var release = new TaskCompletionSource();
        var entered = new TaskCompletionSource();
        var exclusive = broadcaster.RunExclusiveAsync(async () =>
        {
            entered.SetResult();
            await release.Task;
        });
        await entered.Task;
        broadcaster.Publish([new SessionRemoved("1:a")]);

        var flush = broadcaster.FlushAsync();
        await Task.Delay(50);
        Assert.False(flush.IsCompleted);
        Assert.Empty(hub.Sent);

        release.SetResult();
        await Task.WhenAll(exclusive, flush);
        Assert.Single(hub.Sent);
    }

    private sealed class FakeHubContext : IHubContext<OfficeHub>, IHubClients, IClientProxy
    {
        public List<(string Method, object?[] Args)> Sent { get; } = [];
        public int FailuresLeft { get; set; }

        public IHubClients Clients => this;
        public IGroupManager Groups => throw new NotSupportedException();
        public IClientProxy All => this;

        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
        {
            if (FailuresLeft > 0)
            {
                FailuresLeft--;
                throw new InvalidOperationException("send failed");
            }
            lock (Sent) Sent.Add((method, args));
            return Task.CompletedTask;
        }

        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        public IClientProxy Client(string connectionId) => throw new NotSupportedException();
        IClientProxy IHubClients<IClientProxy>.Clients(IReadOnlyList<string> connectionIds) => throw new NotSupportedException();
        public IClientProxy Group(string groupName) => throw new NotSupportedException();
        IClientProxy IHubClients<IClientProxy>.Groups(IReadOnlyList<string> groupNames) => throw new NotSupportedException();
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        public IClientProxy User(string userId) => throw new NotSupportedException();
        public IClientProxy Users(IReadOnlyList<string> userIds) => throw new NotSupportedException();
    }
}
