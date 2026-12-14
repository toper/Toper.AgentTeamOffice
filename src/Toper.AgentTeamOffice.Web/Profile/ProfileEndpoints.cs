using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;
using Toper.AgentTeamOffice.Web.Plugin;

namespace Toper.AgentTeamOffice.Web.Profile;

public static class ProfileEndpoints
{
    public const int MinPasswordLength = 10;

    public sealed record CreateKeyRequest(string? Name);
    public sealed record ChangePasswordRequest(string? Current, string? New);
    public sealed record HookConfigRequest(string? Os, string? Key);
    public sealed record CharacterRequest(string? Character);

    private static readonly string HooksDir = Path.Combine(AppContext.BaseDirectory, "hooks");

    private static int UserId(ClaimsPrincipal p) => int.Parse(p.FindFirstValue(ClaimTypes.NameIdentifier)!);

    /// <summary>
    /// Plugin accounts get their keys and hook configuration from the plugin and have no password: they may only
    /// list and revoke their keys here.
    /// </summary>
    private static Task<bool> IsPluginAccountAsync(ClaimsPrincipal p, AppDbContext db)
    {
        var userId = UserId(p);
        return db.Users.AnyAsync(u => u.Id == userId && u.IsPluginAccount);
    }

    private static IResult Forbidden() => Results.StatusCode(StatusCodes.Status403Forbidden);

    public static IEndpointRouteBuilder MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/profile").RequireAuthorization(AuthEndpoints.UserPolicy);

        group.MapGet("/keys", async (ClaimsPrincipal principal, AppDbContext db) =>
        {
            var userId = UserId(principal);
            var keys = await db.ApiKeys.AsNoTracking()
                .Where(k => k.UserId == userId)
                .OrderBy(k => k.Id)
                .Select(k => new { k.Id, k.Name, k.Prefix, k.CreatedAt, k.LastUsedAt, k.RevokedAt })
                .ToListAsync();
            return Results.Ok(keys);
        });

        group.MapPost("/keys", async (CreateKeyRequest body, ClaimsPrincipal principal, AppDbContext db, ApiKeyService keys) =>
        {
            if (await IsPluginAccountAsync(principal, db)) return Forbidden();
            var name = body.Name?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 100) return Results.BadRequest();

            var (entity, plaintext) = await keys.CreateAsync(UserId(principal), name);
            return Results.Created($"/api/profile/keys/{entity.Id}",
                new { entity.Id, entity.Name, entity.Prefix, Key = plaintext });
        });

        group.MapDelete("/keys/{id:int}", async (int id, ClaimsPrincipal principal, AppDbContext db, ApiKeyService keys) =>
        {
            var userId = UserId(principal);
            if (!await db.ApiKeys.AnyAsync(k => k.Id == id && k.UserId == userId)) return Results.NotFound();
            await keys.RevokeAsync(id);
            return Results.NoContent();
        });

        group.MapPost("/password", async (ChangePasswordRequest body, ClaimsPrincipal principal, AppDbContext db,
            IPasswordHasher<User> hasher, HttpContext http) =>
        {
            if (await IsPluginAccountAsync(principal, db)) return Forbidden();
            if (string.IsNullOrEmpty(body.Current) || body.New is null
                || body.New.Length < MinPasswordLength || body.New.Length > Admin.AdminEndpoints.MaxPasswordLength)
                return Results.BadRequest();

            var user = await db.Users.FirstAsync(u => u.Id == UserId(principal));
            if (hasher.VerifyHashedPassword(user, user.PasswordHash, body.Current) == PasswordVerificationResult.Failed)
                return Results.BadRequest();

            user.PasswordHash = hasher.HashPassword(user, body.New);
            user.SecurityStamp = User.NewSecurityStamp(); // ends the user's other sessions
            await db.SaveChangesAsync();
            await AuthEndpoints.SignInAsync(http, user); // this session continues with the new stamp
            return Results.NoContent();
        });

        // The plaintext key comes in the body (never in the URL): the server only stores its hash.
        group.MapPost("/hook-config", async (HookConfigRequest body, ClaimsPrincipal principal, HttpRequest request,
            AppDbContext db, OfficeOptions options) =>
        {
            if (await IsPluginAccountAsync(principal, db)) return Forbidden();
            if (!HookConfigBuilder.IsSupportedOs(body.Os) || !ApiKeyFormat.TryGetPrefix(body.Key, out var prefix))
                return Results.BadRequest();

            var userId = UserId(principal);
            var hash = ApiKeyService.Hash(body.Key!);
            if (!await db.ApiKeys.AnyAsync(k => k.UserId == userId && k.Prefix == prefix && k.Hash == hash && k.RevokedAt == null))
                return Results.BadRequest();

            var publicUrlConfigured = !string.IsNullOrWhiteSpace(options.PublicUrl);
            var publicUrl = publicUrlConfigured
                ? options.PublicUrl!.TrimEnd('/')
                : $"{request.Scheme}://{request.Host}{request.PathBase}";
            var scriptUrl = $"{publicUrl}/hooks/{HookConfigBuilder.ScriptFile(body.Os!)}";
            return Results.Ok(new
            {
                SettingsJson = HookConfigBuilder.Build(body.Os!, publicUrl, body.Key!),
                ScriptUrl = scriptUrl,
                Instructions = Instructions(body.Os!, scriptUrl, publicUrlConfigured, IsInsecureRemote(publicUrl)),
            });
        });

        // Plugin accounts may choose their character too (it is not a credential).
        group.MapPut("/character", (CharacterRequest body, ClaimsPrincipal principal, AppDbContext db,
            UserDirectory directory, IOfficeSink sink, PluginAccountService accounts) =>
            Characters.SetAsync(db, directory, sink, accounts, UserId(principal), body.Character));

        app.MapGet("/hooks/{file}", (string file) =>
            file is "ato-hook.ps1" or "ato-hook.sh"
                ? Results.File(Path.Combine(HooksDir, file), "text/plain; charset=utf-8", file)
                : Results.NotFound())
            .RequireAuthorization(AuthEndpoints.UserPolicy);

        return app;
    }

    public const string PublicUrlWarning =
        "Uwaga: na serwerze nie ustawiono ATO_PUBLIC_URL, więc ATO_URL wzięto z adresu tego zapytania. "
        + "W produkcji administrator musi ustawić ATO_PUBLIC_URL na adres https biura, inaczej klucz może być wysyłany otwartym tekstem.";

    public const string InsecureUrlWarning =
        "Uwaga: adres biura (ATO_URL) nie jest https, więc klucz API byłby wysyłany nieszyfrowanym HTTP. "
        + "Ustaw ATO_PUBLIC_URL na adres https biura (http jest akceptowalne tylko dla localhost).";

    // Cleartext is fine only for loopback (local dev); any other non-https host would expose the Bearer key.
    /// <summary>Hosts the hook scripts accept over plain http (same list as in ato-hook.ps1 / ato-hook.sh).</summary>
    private static readonly string[] PlainHttpHosts = ["localhost", "127.0.0.1", "[::1]"];

    private static bool IsInsecureRemote(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme != Uri.UriSchemeHttps
        && !PlainHttpHosts.Contains(uri.Host, StringComparer.OrdinalIgnoreCase);

    private static string[] Instructions(string os, string scriptUrl, bool publicUrlConfigured, bool insecure)
    {
        var steps = InstallSteps(os, scriptUrl);
        var warnings = new List<string>();
        if (insecure) warnings.Add(InsecureUrlWarning);
        if (!publicUrlConfigured) warnings.Add(PublicUrlWarning);
        return [.. warnings, .. steps];
    }

    private static string[] InstallSteps(string os, string scriptUrl) => os == HookConfigBuilder.Windows
        ?
        [
            $@"Pobierz skrypt {scriptUrl} i zapisz go jako C:\Users\{HookConfigBuilder.UserPlaceholder}\.claude\hooks\ato-hook.ps1.",
            $"W poniższym fragmencie JSON zamień {HookConfigBuilder.UserPlaceholder} na nazwę swojego konta Windows.",
            "Scal fragment z plikiem ~/.claude/settings.json: dopisz zmienne z \"env\" i wpisy z \"hooks\" do istniejących, nie usuwając swoich hooków.",
            "Uruchom ponownie Claude Code.",
        ]
        :
        [
            $"Pobierz skrypt {scriptUrl} i zapisz go jako ~/.claude/hooks/ato-hook.sh (wymaga curl oraz jq albo python3).",
            "Scal fragment z plikiem ~/.claude/settings.json: dopisz zmienne z \"env\" i wpisy z \"hooks\" do istniejących, nie usuwając swoich hooków.",
            "Uruchom ponownie Claude Code.",
        ];
}
