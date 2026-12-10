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
    /// <summary>Team code for plugin enrollment; null = enrollment disabled (POST /api/v1/enroll answers 404).</summary>
    public string? EnrollCode { get; init; }
    /// <summary>Shared view-only account (no database record); enabled only when both values are set.</summary>
    public string? ViewerLogin { get; init; }
    public string? ViewerPassword { get; init; }
    public bool ViewerEnabled => ViewerLogin is not null && ViewerPassword is not null;

    public static OfficeOptions FromConfiguration(IConfiguration c, ILogger? logger = null)
    {
        var defaults = new OfficeOptions();
        int Int(string key, int fallback) => Positive(c, key, fallback, logger);
        var viewerLogin = Blank(c["ATO_VIEWER_LOGIN"]);
        var viewerPassword = Blank(c["ATO_VIEWER_PASSWORD"]);
        if ((viewerLogin is null) != (viewerPassword is null))
            logger?.LogWarning("Only one of ATO_VIEWER_LOGIN / ATO_VIEWER_PASSWORD is set; the view-only account is disabled");
        return new OfficeOptions
        {
            PublicUrl = c["ATO_PUBLIC_URL"] ?? defaults.PublicUrl,
            DeskCount = Int("ATO_DESK_COUNT", defaults.DeskCount),
            ActiveTimeoutMinutes = Int("ATO_ACTIVE_TIMEOUT_MINUTES", defaults.ActiveTimeoutMinutes),
            IdleTimeoutMinutes = Int("ATO_IDLE_TIMEOUT_MINUTES", defaults.IdleTimeoutMinutes),
            SubagentTimeoutMinutes = Int("ATO_SUBAGENT_TIMEOUT_MINUTES", defaults.SubagentTimeoutMinutes),
            AdminLogin = Blank(c["ATO_ADMIN_LOGIN"]),
            AdminPassword = Blank(c["ATO_ADMIN_PASSWORD"]),
            KnownProxies = (c["ATO_KNOWN_PROXIES"] ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
            IngestPerKeyPerSecond = Int("ATO_INGEST_PER_KEY_PER_SECOND", defaults.IngestPerKeyPerSecond),
            DataDir = Blank(c["ATO_DATA_DIR"]) ?? defaults.DataDir,
            EnrollCode = Blank(c["ATO_ENROLL_CODE"]),
            ViewerLogin = viewerLogin,
            ViewerPassword = viewerPassword,
        };
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    // Missing or unparsable -> default; zero or negative (e.g. a rate of 0 would break the limiter) -> default + warning.
    private static int Positive(IConfiguration c, string key, int fallback, ILogger? logger)
    {
        if (!int.TryParse(c[key], out var value)) return fallback;
        if (value > 0) return value;
        logger?.LogWarning("{Key}={Value} is not a positive number; using the default {Default}", key, value, fallback);
        return fallback;
    }
}
