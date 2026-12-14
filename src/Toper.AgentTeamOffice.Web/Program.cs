using System.Net;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web;
using Toper.AgentTeamOffice.Web.Admin;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;
using Toper.AgentTeamOffice.Web.Plugin;
using Toper.AgentTeamOffice.Web.Profile;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(sp => OfficeOptions.FromConfiguration(
    sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<ILoggerFactory>().CreateLogger<OfficeOptions>()));
builder.Services.AddSingleton(TimeProvider.System);
// Behind a reverse proxy: trust X-Forwarded-For/Proto only from ATO_KNOWN_PROXIES (IPs and CIDRs; default: loopback only).
builder.Services.AddOptions<ForwardedHeadersOptions>().Configure<OfficeOptions>(ConfigureForwardedHeaders);
builder.Services.AddHealthChecks();
// Cookie keys live in the data volume, so a redeploy does not log everyone out.
builder.Services.AddDataProtection().SetApplicationName("Toper.AgentTeamOffice");
builder.Services.AddOptions<KeyManagementOptions>().Configure<OfficeOptions, ILoggerFactory>((keys, office, loggers) =>
    keys.XmlRepository = new FileSystemXmlRepository(new DirectoryInfo(Path.Combine(office.DataDir, "dp-keys")), loggers));
builder.Services.AddDbContext<AppDbContext>((sp, o) =>
    o.UseSqlite(AppDbContext.ConnectionString(sp.GetRequiredService<OfficeOptions>().DataDir)));
builder.Services.AddOfficeAuth();
builder.Services.AddSingleton<ApiKeyService>();
builder.Services.AddOfficeRateLimits();
builder.Services.AddSingleton(new ToolClassifier());
builder.Services.AddSingleton<OfficeState>();
builder.Services.AddSingleton<UserDirectory>();
builder.Services.AddSingleton<ChatLog>();
builder.Services.AddSingleton<OfficeBroadcaster>();
builder.Services.AddSingleton<IOfficeSink>(sp => sp.GetRequiredService<OfficeBroadcaster>());
builder.Services.AddHostedService(sp => sp.GetRequiredService<OfficeBroadcaster>());
builder.Services.AddHostedService<ExpiryService>();
builder.Services.AddSingleton<PluginAccountService>();
builder.Services.AddSingleton<LoginLinkStore>();
builder.Services.AddSignalR();

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    var options = scope.ServiceProvider.GetRequiredService<OfficeOptions>();
    Directory.CreateDirectory(options.DataDir);
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
    await AdminSeeder.SeedAsync(db, options, scope.ServiceProvider.GetRequiredService<TimeProvider>(),
        scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<User>>());
}
await app.Services.GetRequiredService<UserDirectory>().ReloadAsync();

// The SPA (frontend build output in wwwroot, git-ignored) is optional: without it the API still runs.
// Checked through the file provider (not Directory.Exists): the host may create an empty web root,
// and in Development files can come from the static web assets manifest.
app.UseForwardedHeaders();
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    // Keys and passwords must never travel in cleartext: every API, hub and hook request needs HTTPS
    // (behind a TLS-terminating proxy: X-Forwarded-Proto from ATO_KNOWN_PROXIES). /healthz and static files stay open.
    app.Use(async (ctx, next) =>
    {
        var path = ctx.Request.Path;
        var guarded = path.StartsWithSegments("/api") || path.StartsWithSegments("/hubs") || path.StartsWithSegments("/hooks");
        if (guarded && !ctx.Request.IsHttps)
        {
            await Results.BadRequest(new { error = "HTTPS wymagany" }).ExecuteAsync(ctx);
            return;
        }
        await next();
    });
}

var hasSpa = app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists;
if (hasSpa)
{
    app.UseDefaultFiles();
    // 3D models of the office scene (.glb) are not in the default content type map.
    var contentTypes = new FileExtensionContentTypeProvider();
    contentTypes.Mappings[".glb"] = "model/gltf-binary";
    app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });
}

app.UseLoginRateLimitKey();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapHealthChecks("/healthz");
app.MapAuthEndpoints();
app.MapProfileEndpoints();
app.MapAdminEndpoints();
app.MapIngestEndpoints();
app.MapPluginEndpoints();
app.MapHub<OfficeHub>("/hubs/office").RequireAuthorization();
if (hasSpa)
{
    // Client-side routes get index.html; unknown /api, /hubs, /hooks paths and missing files stay 404.
    app.MapFallbackToFile("{*path:nonfile:regex(^(?!(api|hubs|hooks)(/|$)))}", "index.html");
}

app.Run();

static void ConfigureForwardedHeaders(ForwardedHeadersOptions forwarded, OfficeOptions office)
{
    forwarded.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    if (office.KnownProxies.Length == 0) return; // framework default: only loopback is trusted

    forwarded.KnownProxies.Clear();
    forwarded.KnownIPNetworks.Clear();
    foreach (var entry in office.KnownProxies)
    {
        if (entry.Contains('/'))
        {
            if (!System.Net.IPNetwork.TryParse(entry, out var network))
                throw new InvalidOperationException($"ATO_KNOWN_PROXIES: invalid CIDR '{entry}'.");
            forwarded.KnownIPNetworks.Add(network);
        }
        else
        {
            if (!IPAddress.TryParse(entry, out var address))
                throw new InvalidOperationException($"ATO_KNOWN_PROXIES: invalid IP address '{entry}'.");
            forwarded.KnownProxies.Add(address);
        }
    }
}

public partial class Program;
