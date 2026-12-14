using System.Text;

namespace Toper.AgentTeamOffice.Web.Office;

/// <summary>A chat message as clients see it. <see cref="Guest"/>: written from the shared view-only account.</summary>
public sealed record ChatMessage(long Id, string Author, string Color, bool Guest, string Text, DateTimeOffset At);

/// <summary>
/// The office chat: the last <see cref="Capacity"/> messages in memory (gone after a restart, by design)
/// and a per-sender rate limit. Thread-safe.
/// </summary>
public sealed class ChatLog(TimeProvider time)
{
    public const int Capacity = 100;
    public const int MaxTextLength = 500;
    public const int MaxNickLength = 24;
    public static readonly TimeSpan MinInterval = TimeSpan.FromSeconds(1);

    private readonly object _gate = new();
    private readonly Queue<ChatMessage> _messages = new();
    private readonly Dictionary<string, DateTimeOffset> _lastSent = new();
    private long _nextId;

    public IReadOnlyList<ChatMessage> Recent()
    {
        lock (_gate) return _messages.ToList();
    }

    /// <summary>
    /// Adds a message from <paramref name="senderKey"/> (one key per person or connection).
    /// Returns null with <paramref name="error"/> set when the text is empty or the sender writes too fast.
    /// </summary>
    public ChatMessage? TryAdd(string senderKey, string author, string color, bool guest, string? text, out string? error)
    {
        var clean = Clean(text, MaxTextLength);
        if (clean.Length == 0)
        {
            error = "Wiadomość jest pusta.";
            return null;
        }

        // Check and update of the rate limit happen under one lock: parallel sends cannot both pass.
        lock (_gate)
        {
            var now = time.GetUtcNow();
            if (_lastSent.TryGetValue(senderKey, out var last) && now - last < MinInterval)
            {
                error = "Za szybko — odczekaj chwilę.";
                return null;
            }
            _lastSent[senderKey] = now;

            var message = new ChatMessage(++_nextId, author, color, guest, clean, now);
            _messages.Enqueue(message);
            while (_messages.Count > Capacity) _messages.Dequeue();
            error = null;
            return message;
        }
    }

    /// <summary>Forgets the rate-limit entry of a sender that is gone (e.g. a closed connection).</summary>
    public void Forget(string senderKey)
    {
        lock (_gate) _lastSent.Remove(senderKey);
    }

    /// <summary>A guest's nickname: cleaned and shortened; empty means none.</summary>
    public static string CleanNick(string? nick) => Clean(nick, MaxNickLength);

    /// <summary>Trims, drops control characters (newlines become spaces) and cuts to <paramref name="max"/> characters.</summary>
    public static string Clean(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var sb = new StringBuilder(Math.Min(text.Length, max + 1));
        foreach (var rune in text.EnumerateRunes())
        {
            if (Rune.IsControl(rune))
            {
                if (rune.Value is '\n' or '\r' or '\t') sb.Append(' ');
                continue;
            }
            if (rune.Utf16SequenceLength + sb.Length > max * 2) break; // hard cap before the final cut
            sb.Append(rune.ToString());
        }
        var result = sb.ToString().Trim();
        if (result.Length <= max) return result;
        // Cut on a rune boundary.
        var cut = max;
        if (char.IsHighSurrogate(result[cut - 1])) cut--;
        return result[..cut].TrimEnd();
    }
}
