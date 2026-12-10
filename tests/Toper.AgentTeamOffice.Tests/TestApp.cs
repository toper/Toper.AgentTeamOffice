using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Time.Testing;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>
/// Test host: temp ATO_DATA_DIR, Development environment by default, overridable
/// configuration (ATO_* keys), optional web root (SPA files), optional service overrides, FakeTimeProvider (starts at the real "now", so cookie expiry matches
/// the HttpClient cookie container's real clock) and an https://localhost client.
/// </summary>
public sealed class TestApp : WebApplicationFactory<Program>
{
    private readonly string _dataDir = Path.Combine(Path.GetTempPath(), "ato-tests-" + Guid.NewGuid().ToString("N"));
    private readonly Dictionary<string, string?> _settings;
    private readonly string _environment;
    private readonly string? _webRoot;
    private readonly Action<IServiceCollection>? _services;

    public FakeTimeProvider Time { get; }

    public TestApp(
        IDictionary<string, string?>? settings = null,
        string environment = "Development",
        FakeTimeProvider? time = null,
        string? webRoot = null,
        Action<IServiceCollection>? services = null)
    {
        _environment = environment;
        _webRoot = webRoot;
        _services = services;
        Time = time ?? new FakeTimeProvider(DateTimeOffset.UtcNow);
        Directory.CreateDirectory(_dataDir);
        _settings = new Dictionary<string, string?> { ["ATO_DATA_DIR"] = _dataDir };
        if (settings is not null)
        {
            foreach (var (key, value) in settings) _settings[key] = value;
        }
    }

    public string DataDir => _dataDir;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(_environment);
        if (_webRoot is not null) builder.UseSetting(WebHostDefaults.WebRootKey, _webRoot);
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(_settings));
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Time);
            _services?.Invoke(services);
        });
    }

    protected override void ConfigureClient(HttpClient client) =>
        client.BaseAddress = new Uri("https://localhost");

    /// <summary>Client with BaseAddress https://localhost (Secure cookies work).</summary>
    public HttpClient CreateHttpsClient() => CreateClient(new WebApplicationFactoryClientOptions
    {
        BaseAddress = new Uri("https://localhost"),
    });

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            try { Directory.Delete(_dataDir, recursive: true); } catch (IOException) { }
        }
    }
}
