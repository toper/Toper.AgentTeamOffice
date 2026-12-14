namespace Toper.AgentTeamOffice.Web.Data;

public class User
{
    public int Id { get; set; }
    public string Login { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string Color { get; set; } = "#2C7BE5";
    public int? Desk { get; set; }
    /// <summary>Chosen office character (model id, e.g. "anna"); null = picked from the user id.</summary>
    public string? Character { get; set; }
    public bool IsAdmin { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>Created by plugin enrollment: generated login, no password hash, never an admin.</summary>
    public bool IsPluginAccount { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// Copied into the auth cookie at login; a cookie whose stamp no longer matches is rejected.
    /// Rotated on password change/reset and on deactivation, which ends all existing sessions.
    /// </summary>
    public string SecurityStamp { get; set; } = NewSecurityStamp();

    public static string NewSecurityStamp() => Guid.NewGuid().ToString("N");
}
