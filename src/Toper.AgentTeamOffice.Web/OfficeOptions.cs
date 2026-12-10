namespace Toper.AgentTeamOffice.Web;

public sealed record OfficeOptions
{
    public string PublicUrl { get; init; } = "";
    public int DeskCount { get; init; } = 12;
    public int ActiveTimeoutMinutes { get; init; } = 10;
    public int IdleTimeoutMinutes { get; init; } = 30;
    public int SubagentTimeoutMinutes { get; init; } = 10;
    public string? AdminLogin { get; init; }
    public string? AdminPassword { get; init; }
    public string[] KnownProxies { get; init; } = [];
    public int IngestPerKeyPerSecond { get; init; } = 20;
    public string DataDir { get; init; } = "/data";

    public static OfficeOptions FromConfiguration(IConfiguration c)
    {
        var defaults = new OfficeOptions();
        return new OfficeOptions
        {
            PublicUrl = c["ATO_PUBLIC_URL"] ?? defaults.PublicUrl,
            DeskCount = Int(c, "ATO_DESK_COUNT", defaults.DeskCount),
            ActiveTimeoutMinutes = Int(c, "ATO_ACTIVE_TIMEOUT_MINUTES", defaults.ActiveTimeoutMinutes),
            IdleTimeoutMinutes = Int(c, "ATO_IDLE_TIMEOUT_MINUTES", defaults.IdleTimeoutMinutes),
            SubagentTimeoutMinutes = Int(c, "ATO_SUBAGENT_TIMEOUT_MINUTES", defaults.SubagentTimeoutMinutes),
            AdminLogin = Blank(c["ATO_ADMIN_LOGIN"]),
            AdminPassword = Blank(c["ATO_ADMIN_PASSWORD"]),
            KnownProxies = (c["ATO_KNOWN_PROXIES"] ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
            IngestPerKeyPerSecond = Int(c, "ATO_INGEST_PER_KEY_PER_SECOND", defaults.IngestPerKeyPerSecond),
            DataDir = Blank(c["ATO_DATA_DIR"]) ?? defaults.DataDir,
        };
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    private static int Int(IConfiguration c, string key, int fallback) =>
        int.TryParse(c[key], out var value) ? value : fallback;
}
