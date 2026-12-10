using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Toper.AgentTeamOffice.Web;
using Toper.AgentTeamOffice.Web.Admin;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Ingest;
using Toper.AgentTeamOffice.Web.Office;
using Toper.AgentTeamOffice.Web.Profile;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(sp => OfficeOptions.FromConfiguration(sp.GetRequiredService<IConfiguration>()));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHealthChecks();
builder.Services.AddDbContext<AppDbContext>((sp, o) =>
    o.UseSqlite(AppDbContext.ConnectionString(sp.GetRequiredService<OfficeOptions>().DataDir)));
builder.Services.AddOfficeAuth();
builder.Services.AddSingleton<ApiKeyService>();
builder.Services.AddOfficeRateLimits();
builder.Services.AddSingleton(new ToolClassifier());
builder.Services.AddSingleton<OfficeState>();
builder.Services.AddSingleton<UserDirectory>();
builder.Services.AddSingleton<OfficeBroadcaster>();
builder.Services.AddSingleton<IOfficeSink>(sp => sp.GetRequiredService<OfficeBroadcaster>());
builder.Services.AddHostedService(sp => sp.GetRequiredService<OfficeBroadcaster>());
builder.Services.AddHostedService<ExpiryService>();
builder.Services.AddSignalR();

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    var options = scope.ServiceProvider.GetRequiredService<OfficeOptions>();
    Directory.CreateDirectory(options.DataDir);
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
    await AdminSeeder.SeedAsync(db, options, scope.ServiceProvider.GetRequiredService<TimeProvider>());
}
await app.Services.GetRequiredService<UserDirectory>().ReloadAsync();

// The SPA (frontend build output in wwwroot, git-ignored) is optional: without it the API still runs.
// Checked through the file provider (not Directory.Exists): the host may create an empty web root,
// and in Development files can come from the static web assets manifest.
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
app.MapHub<OfficeHub>("/hubs/office").RequireAuthorization();
if (hasSpa)
{
    // Client-side routes get index.html; unknown /api, /hubs, /hooks paths and missing files stay 404.
    app.MapFallbackToFile("{*path:nonfile:regex(^(?!(api|hubs|hooks)(/|$)))}", "index.html");
}

app.Run();

public partial class Program;
