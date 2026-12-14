using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace Toper.AgentTeamOffice.Web.Auth;

/// <summary>
/// The shared view-only account from ATO_VIEWER_LOGIN / ATO_VIEWER_PASSWORD: no database record, role
/// <see cref="Role"/>, sees only the live office. Its cookie has no NameIdentifier claim.
/// </summary>
public static class ViewerAccount
{
    public const string Role = "viewer";
    public const string DisplayName = "Podgląd";
    public const string Color = "#8A8F98";

    /// <summary>Security stamp derived from the configuration: changing the login or password ends viewer sessions.</summary>
    public static string Stamp(OfficeOptions o) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(o.ViewerLogin + "\n" + o.ViewerPassword)));

    public static bool Matches(OfficeOptions o, string login, string password) =>
        o.ViewerEnabled
        && string.Equals(login, o.ViewerLogin, StringComparison.OrdinalIgnoreCase)
        && CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(password)),
            SHA256.HashData(Encoding.UTF8.GetBytes(o.ViewerPassword!)));

    public static Task SignInAsync(HttpContext http, OfficeOptions o)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.Name, o.ViewerLogin!),
            new(ClaimTypes.Role, Role),
            new(AuthEndpoints.SecurityStampClaim, Stamp(o)),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
        return http.SignInAsync(principal, new AuthenticationProperties { IsPersistent = true });
    }
}
