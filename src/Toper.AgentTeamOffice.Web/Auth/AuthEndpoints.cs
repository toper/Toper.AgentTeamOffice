using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Data;

namespace Toper.AgentTeamOffice.Web.Auth;

public static class AuthEndpoints
{
    public const string CookieName = "ato_auth";
    public const string AdminPolicy = "admin";
    public const string AdminRole = "admin";

    public sealed record LoginRequest(string? Login, string? Password);

    public static IServiceCollection AddOfficeAuth(this IServiceCollection services)
    {
        services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(o =>
            {
                o.Cookie.Name = CookieName;
                o.Cookie.HttpOnly = true;
                o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
                o.Cookie.SameSite = SameSiteMode.Lax;
                o.ExpireTimeSpan = TimeSpan.FromDays(14);
                o.SlidingExpiration = true;
                o.Events.OnRedirectToLogin = ctx => Status(ctx, StatusCodes.Status401Unauthorized);
                o.Events.OnRedirectToAccessDenied = ctx => Status(ctx, StatusCodes.Status403Forbidden);
                o.Events.OnValidatePrincipal = ValidateActiveAsync;
            });
        services.AddAuthorizationBuilder()
            .AddPolicy(AdminPolicy, p => p.RequireRole(AdminRole));
        return services;
    }

    // API and hook-script paths answer with a status code; only page navigation is redirected.
    private static Task Status(RedirectContext<CookieAuthenticationOptions> ctx, int code)
    {
        if (ctx.Request.Path.StartsWithSegments("/api") || ctx.Request.Path.StartsWithSegments("/hooks"))
        {
            ctx.Response.StatusCode = code;
            return Task.CompletedTask;
        }
        ctx.Response.Redirect(ctx.RedirectUri);
        return Task.CompletedTask;
    }

    private static async Task ValidateActiveAsync(CookieValidatePrincipalContext ctx)
    {
        var idClaim = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var wasAdmin = ctx.Principal?.IsInRole(AdminRole) ?? false;
        var valid = int.TryParse(idClaim, out var id)
            && await ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>()
                .Users.AnyAsync(u => u.Id == id && u.IsActive && u.IsAdmin == wasAdmin);
        if (!valid)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync();
        }
    }

    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth");

        group.MapPost("/login", async (LoginRequest body, AppDbContext db, IPasswordHasher<User> hasher, HttpContext http) =>
        {
            if (string.IsNullOrEmpty(body.Login) || string.IsNullOrEmpty(body.Password)) return Results.Unauthorized();

            var user = await db.Users.FirstOrDefaultAsync(u => u.Login == body.Login);
            if (user is null || !user.IsActive) return Results.Unauthorized();
            if (hasher.VerifyHashedPassword(user, user.PasswordHash, body.Password) == PasswordVerificationResult.Failed)
                return Results.Unauthorized();

            var claims = new List<Claim>
            {
                new(ClaimTypes.NameIdentifier, user.Id.ToString()),
                new(ClaimTypes.Name, user.Login),
            };
            if (user.IsAdmin) claims.Add(new Claim(ClaimTypes.Role, AdminRole));
            var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
            await http.SignInAsync(principal, new AuthenticationProperties { IsPersistent = true });
            return Results.NoContent();
        }).RequireRateLimiting(RateLimits.Login);

        group.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync();
            return Results.NoContent();
        });

        group.MapGet("/me", async (ClaimsPrincipal principal, AppDbContext db) =>
        {
            var id = int.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == id);
            return Results.Ok(new { u.Id, u.Login, u.DisplayName, u.Color, u.Desk, u.IsAdmin });
        }).RequireAuthorization();

        return app;
    }
}
