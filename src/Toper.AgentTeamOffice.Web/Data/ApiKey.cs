namespace Toper.AgentTeamOffice.Web.Data;

public class ApiKey
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>The 8 [a-z0-9] chars after "ato_" in a key "ato_&lt;prefix&gt;_&lt;secret&gt;" (see ApiKeyFormat), unique.</summary>
    public string Prefix { get; set; } = "";
    /// <summary>Hex SHA-256 of the whole key.</summary>
    public string Hash { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}
