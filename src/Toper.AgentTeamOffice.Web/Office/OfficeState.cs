namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>
/// Pure in-memory office state: turns hook events into session/subagent state and emits deltas.
/// No I/O, time is passed explicitly, all access is serialized by a single lock.
/// Deltas within one call are ordered deterministically: subagent changes first, then the session change.
/// </summary>
public sealed class OfficeState(ToolClassifier classifier, OfficeOptions options)
{
    /// <summary>What a session or a subagent does now and what last happened to it.</summary>
    private sealed class Doing(string state)
    {
        public string State { get; private set; } = state;
        public string? Activity { get; private set; }
        public string? Signal { get; private set; }
        public int SignalSeq { get; private set; }

        public void Set(string state, string? activity = null) => (State, Activity) = (state, activity);

        public void Send(string signal) => (Signal, SignalSeq) = (signal, SignalSeq + 1);
    }

    private sealed class SessionRec(int userId, string sessionId)
    {
        public string Key { get; } = $"{userId}:{sessionId}";
        public Doing Doing { get; } = new(ActorState.Idle);
        public DateTimeOffset LastEventAt;

        public SessionView ToView() => new(Key, userId, sessionId, Doing.State, LastEventAt,
            Doing.Activity, Doing.Signal, Doing.SignalSeq);
    }

    private sealed class SubagentRec(SessionRec session, int userId, string agentId)
    {
        public string Key { get; } = $"{session.Key}:{agentId}";
        public string SessionKey { get; } = session.Key;
        public string? AgentType;
        public Doing Doing { get; } = new(ActorState.Thinking);
        public DateTimeOffset LastEventAt;

        public SubagentView ToView() => new(Key, SessionKey, userId, agentId, AgentType, Doing.State, LastEventAt,
            Doing.Activity, Doing.Signal, Doing.SignalSeq);
    }

    private readonly object _gate = new();
    private readonly Dictionary<string, SessionRec> _sessions = new(StringComparer.Ordinal);
    private readonly Dictionary<string, SubagentRec> _subagents = new(StringComparer.Ordinal);
    private readonly HashSet<int> _blocked = []; // users removed by an admin; their late events are ignored

    public IReadOnlyList<OfficeDelta> Apply(int userId, HookEvent e, DateTimeOffset now)
    {
        lock (_gate)
        {
            var deltas = new List<OfficeDelta>();
            if (_blocked.Contains(userId)) return deltas;
            var sessionKey = $"{userId}:{e.SessionId}";
            var hasAgent = e.AgentId is not null;

            // Events that are not tied to a session never create one.
            if (e.Event == "SubagentStart" && !hasAgent) return deltas;
            // SubagentStop only removes a known subagent of a known session.
            if (e.Event == "SubagentStop" && (!hasAgent || !_sessions.ContainsKey(sessionKey))) return deltas;
            if (e.Event == "SessionEnd")
            {
                if (_sessions.TryGetValue(sessionKey, out var ending))
                {
                    RemoveSubagentsOf(sessionKey, deltas);
                    _sessions.Remove(sessionKey);
                    deltas.Add(new SessionRemoved(ending.Key));
                }
                return deltas;
            }

            var created = false;
            if (!_sessions.TryGetValue(sessionKey, out var session))
            {
                session = new SessionRec(userId, e.SessionId);
                _sessions[sessionKey] = session;
                created = true;
            }
            var before = created ? null : session.ToView();

            session.LastEventAt = now;

            var sessionLevel = IsSessionLevel(e);
            if (sessionLevel)
            {
                ApplySessionEvent(e, session, deltas);
            }
            else if (e.Event == "SubagentStop")
            {
                if (hasAgent && _subagents.Remove($"{sessionKey}:{e.AgentId}", out var gone))
                    deltas.Add(new SubagentRemoved(gone.Key));
            }
            else if (hasAgent)
            {
                ApplySubagentEvent(e, session, userId, now, deltas);
            }
            else
            {
                ApplyTargetState(e, session.Doing);
            }

            if (before is null || Differs(before, session.ToView()))
                deltas.Add(new SessionUpdated(session.ToView()));
            return deltas;
        }
    }

    public IReadOnlyList<OfficeDelta> Expire(DateTimeOffset now)
    {
        lock (_gate)
        {
            var deltas = new List<OfficeDelta>();
            var active = TimeSpan.FromMinutes(options.ActiveTimeoutMinutes);
            var idle = TimeSpan.FromMinutes(options.IdleTimeoutMinutes);
            var subagent = TimeSpan.FromMinutes(options.SubagentTimeoutMinutes);

            foreach (var session in _sessions.Values.OrderBy(s => s.Key, StringComparer.Ordinal).ToList())
            {
                var age = now - session.LastEventAt;
                var removeSession = session.Doing.State == ActorState.Idle && age >= idle;

                foreach (var sub in SubagentsOf(session.Key))
                {
                    if (removeSession || now - sub.LastEventAt >= subagent)
                    {
                        _subagents.Remove(sub.Key);
                        deltas.Add(new SubagentRemoved(sub.Key));
                    }
                }

                if (removeSession)
                {
                    _sessions.Remove(session.Key);
                    deltas.Add(new SessionRemoved(session.Key));
                }
                else if (session.Doing.State != ActorState.Idle && age >= active)
                {
                    session.Doing.Set(ActorState.Idle);
                    deltas.Add(new SessionUpdated(session.ToView()));
                }
            }
            return deltas;
        }
    }

    /// <summary>
    /// Removes the user's sessions and blocks the user: events applied afterwards (e.g. an ingest
    /// request that passed authentication before the deactivation) are ignored until <see cref="Unblock"/>.
    /// </summary>
    public IReadOnlyList<OfficeDelta> RemoveUser(int userId)
    {
        lock (_gate)
        {
            _blocked.Add(userId);
            var deltas = new List<OfficeDelta>();
            foreach (var session in _sessions.Values.Where(s => s.ToView().UserId == userId)
                         .OrderBy(s => s.Key, StringComparer.Ordinal).ToList())
            {
                RemoveSubagentsOf(session.Key, deltas);
                _sessions.Remove(session.Key);
                deltas.Add(new SessionRemoved(session.Key));
            }
            return deltas;
        }
    }

    /// <summary>Lifts the block set by <see cref="RemoveUser"/> (the user is active again).</summary>
    public void Unblock(int userId)
    {
        lock (_gate) _blocked.Remove(userId);
    }

    public (IReadOnlyList<SessionView>, IReadOnlyList<SubagentView>) Live()
    {
        lock (_gate)
        {
            return (
                _sessions.Values.OrderBy(s => s.Key, StringComparer.Ordinal).Select(s => s.ToView()).ToList(),
                _subagents.Values.OrderBy(s => s.Key, StringComparer.Ordinal).Select(s => s.ToView()).ToList());
        }
    }

    // Stop / StopFailure / SessionStart / idle_prompt are session-level even when the event carries an AgentId.
    private static bool IsSessionLevel(HookEvent e) =>
        e.Event is "SessionStart" or "Stop" or "StopFailure"
        || (e.Event == "Notification" && e.NotificationType == "idle_prompt");

    private void ApplySessionEvent(HookEvent e, SessionRec session, List<OfficeDelta> deltas)
    {
        if (e.Event == "Stop" && session.Doing.State != ActorState.Idle) session.Doing.Send(ActorSignal.TurnDone);
        // "Waiting for input" says nothing new about a turn that ended with an API error.
        var blocked = e.Event == "StopFailure"
            || (e.Event == "Notification" && session.Doing.Activity == ActorActivity.Blocked);
        session.Doing.Set(ActorState.Idle, blocked ? ActorActivity.Blocked : null);
        if (e.Event != "SessionStart") RemoveSubagentsOf(session.Key, deltas);
    }

    private void ApplySubagentEvent(HookEvent e, SessionRec session, int userId, DateTimeOffset now, List<OfficeDelta> deltas)
    {
        var key = $"{session.Key}:{e.AgentId}";
        var created = !_subagents.TryGetValue(key, out var sub);
        if (created)
        {
            sub = new SubagentRec(session, userId, e.AgentId!);
            _subagents[key] = sub;
        }
        var before = created ? null : sub!.ToView();

        sub!.LastEventAt = now;
        if (!string.IsNullOrEmpty(e.AgentType)) sub.AgentType = e.AgentType;
        ApplyTargetState(e, sub.Doing);

        if (before is null || Differs(before, sub.ToView()))
            deltas.Add(new SubagentUpdated(sub.ToView()));
    }

    private void ApplyTargetState(HookEvent e, Doing doing)
    {
        switch (e.Event)
        {
            case "PostToolUseFailure":
                doing.Set(ActorState.Thinking);
                doing.Send(ActorSignal.ToolFailed);
                break;
            case "UserPromptSubmit":
            case "PostToolUse":
            case "SubagentStart":
                doing.Set(ActorState.Thinking);
                break;
            case "PreCompact":
                doing.Set(ActorState.Thinking, ActorActivity.Compact);
                break;
            case "TaskCompleted":
                doing.Send(ActorSignal.TaskDone);
                break;
            case "PreToolUse":
                switch (classifier.Classify(e.Tool))
                {
                    case ToolActivity.Library: doing.Set(ActorState.Library, ToolClassifier.ActivityOf(e.Tool)); break;
                    case ToolActivity.Computer: doing.Set(ActorState.Computer, ToolClassifier.ActivityOf(e.Tool)); break;
                }
                break;
            case "PermissionRequest":
                doing.Set(ActorState.Waiting);
                break;
            case "Notification" when e.NotificationType == "permission_prompt":
                doing.Set(ActorState.Waiting);
                break;
        }
    }

    private void RemoveSubagentsOf(string sessionKey, List<OfficeDelta> deltas)
    {
        foreach (var sub in SubagentsOf(sessionKey))
        {
            _subagents.Remove(sub.Key);
            deltas.Add(new SubagentRemoved(sub.Key));
        }
    }

    private List<SubagentRec> SubagentsOf(string sessionKey) =>
        _subagents.Values.Where(s => s.SessionKey == sessionKey)
            .OrderBy(s => s.Key, StringComparer.Ordinal).ToList();

    private static bool Differs(SessionView a, SessionView b) =>
        a with { LastEventAt = default } != b with { LastEventAt = default };

    private static bool Differs(SubagentView a, SubagentView b) =>
        a with { LastEventAt = default } != b with { LastEventAt = default };
}
