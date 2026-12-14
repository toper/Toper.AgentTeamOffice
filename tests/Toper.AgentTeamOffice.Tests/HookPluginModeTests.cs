using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Data;
using Toper.AgentTeamOffice.Web.Office;
using static Toper.AgentTeamOffice.Tests.HookScriptRunner;

namespace Toper.AgentTeamOffice.Tests;

/// <summary>
/// Plugin mode of the hook scripts (non-empty CLAUDE_PLUGIN_DATA). On Windows the Sh variant only gets the no-op test:
/// there the plugin runs the ps1 variant.
/// </summary>
public class HookPluginModeTests
{
    private const string Registered = "Zarejestrowano w biurze jako ";
    private const string Opened = "Otworzyłem biuro w przeglądarce";
    private const string NoKey = "Brak rejestracji w biurze – zacznij nową sesję Claude Code";
    private const string NameHint = "Zmień też imię w /plugin → biuro → Configure options.";

    /// <summary>Temp plugin data dir plus a config.json pointing at <c>url</c>.</summary>
    private sealed class Plugin : IDisposable
    {
        private readonly DirectoryInfo _root = Directory.CreateTempSubdirectory("ato-plugin-");

        public Plugin(string url, string code)
        {
            Directory.CreateDirectory(DataDir);
            File.WriteAllText(ConfigPath, JsonSerializer.Serialize(new { url, enrollCode = code }), new UTF8Encoding(false));
        }

        public string Root => _root.FullName;
        public string DataDir => Path.Combine(Root, "data");
        public string ConfigPath => Path.Combine(Root, "config.json");
        public string KeyFile => Path.Combine(DataDir, "klucz");
        public string NameFile => Path.Combine(DataDir, "imie");

        public string? Key => File.Exists(KeyFile) ? File.ReadAllText(KeyFile).Trim() : null;
        public string? Name => File.Exists(NameFile) ? File.ReadAllText(NameFile, Encoding.UTF8).Trim() : null;

        public Dictionary<string, string> Env(string? displayName = null)
        {
            var env = new Dictionary<string, string>
            {
                ["CLAUDE_PLUGIN_DATA"] = DataDir,
                ["ATO_PLUGIN_CONFIG"] = ConfigPath,
            };
            if (displayName is not null) env["CLAUDE_PLUGIN_OPTION_DISPLAY_NAME"] = displayName;
            return env;
        }

        public void Dispose()
        {
            try { _root.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private static string NewCode() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

    private static (TestApp App, string Address) StartServer(string code)
    {
        var app = new TestApp(new Dictionary<string, string?>
        {
            ["ATO_ADMIN_LOGIN"] = TestUsers.AdminLogin,
            ["ATO_ADMIN_PASSWORD"] = TestUsers.AdminPassword,
            ["ATO_ENROLL_CODE"] = code,
        });
        app.UseKestrel(0);
        app.StartServer();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!
            .Addresses.First().Replace("localhost", "127.0.0.1");
        return (app, address);
    }

    private static T Db<T>(TestApp app, Func<AppDbContext, T> query)
    {
        using var scope = app.Services.CreateScope();
        return query(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private static string SessionStart(string id = "sess-plugin") =>
        JsonSerializer.Serialize(new { session_id = id, hook_event_name = "SessionStart", prompt = "SECRET_PROMPT" });

    private static string PreToolUse(string id) =>
        JsonSerializer.Serialize(new { session_id = id, hook_event_name = "PreToolUse", tool_name = "Read", tool_input = new { file_path = "SECRET" } });

    private static string[] Lines(HookRun run) => run.Stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.TrimEnd('\r')).ToArray();

    private static string SystemMessage(HookRun run)
    {
        Assert.Equal(0, run.ExitCode);
        var line = Assert.Single(Lines(run));
        var json = JsonDocument.Parse(line).RootElement;
        Assert.Equal("systemMessage", Assert.Single(json.EnumerateObject()).Name);
        return json.GetProperty("systemMessage").GetString()!;
    }

    private static Task<HookRun> EnrollAsync(string script, Plugin plugin, string? displayName, Dictionary<string, string>? extra = null)
    {
        var env = plugin.Env(displayName);
        if (extra is not null) foreach (var (k, v) in extra) env[k] = v;
        return RunAsync(script, SessionStart(), env, args: ["enroll"]);
    }

    /// <summary>A TCP listener that records connections and never answers.</summary>
    private sealed class SilentListener : IAsyncDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly List<TcpClient> _held = [];
        private readonly CancellationTokenSource _stop = new();
        private readonly Task _accepting;

        public SilentListener()
        {
            _listener.Start();
            _accepting = Task.Run(async () =>
            {
                try
                {
                    while (true)
                    {
                        var client = await _listener.AcceptTcpClientAsync(_stop.Token);
                        lock (_held) _held.Add(client);
                    }
                }
                catch (OperationCanceledException) { }
            });
        }

        public string Url => $"http://127.0.0.1:{((IPEndPoint)_listener.LocalEndpoint).Port}";

        public int Connections
        {
            get { lock (_held) return _held.Count; }
        }

        public async ValueTask DisposeAsync()
        {
            await _stop.CancelAsync();
            await _accepting;
            _listener.Stop();
            lock (_held) foreach (var c in _held) c.Dispose();
            _stop.Dispose();
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_on_SessionStart_writes_key_and_prints_systemMessage(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);

        var run = await EnrollAsync(script, plugin, "Zażółć Gęśl");

        Assert.Equal("Zarejestrowano w biurze jako Zażółć Gęśl", SystemMessage(run));
        Assert.Equal("", run.Stderr);
        Assert.StartsWith("ato_", plugin.Key);
        Assert.Equal("Zażółć Gęśl", plugin.Name);
        var user = Db(app, db => db.Users.Single(u => u.DisplayName == "Zażółć Gęśl"));
        Assert.True(user.IsPluginAccount);
        Assert.NotNull(await app.Services.GetRequiredService<ApiKeyService>().ResolveAsync(plugin.Key!));
    }

    [Theory]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_makes_existing_files_private(string script)
    {
        // umask only covers new files: a key written into an existing 0644 file must still end up 0600.
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        File.WriteAllText(plugin.KeyFile, "stale\n"); // malformed key: enrollment runs and overwrites it
        File.WriteAllText(plugin.NameFile, "Anna");
        if (!OperatingSystem.IsWindows())
        {
            var shared = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead | UnixFileMode.OtherRead;
            File.SetUnixFileMode(plugin.KeyFile, shared);
            File.SetUnixFileMode(plugin.NameFile, shared);
            File.SetUnixFileMode(plugin.DataDir, shared | UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute);
        }

        var run = await EnrollAsync(script, plugin, "Anna");

        Assert.Equal(Registered + "Anna", SystemMessage(run));
        Assert.StartsWith("ato_", plugin.Key);
        if (!OperatingSystem.IsWindows())
        {
            var owner = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            Assert.Equal(owner, File.GetUnixFileMode(plugin.KeyFile));
            Assert.Equal(owner, File.GetUnixFileMode(plugin.NameFile));
            Assert.Equal(owner | UnixFileMode.UserExecute, File.GetUnixFileMode(plugin.DataDir));
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_with_existing_key_does_nothing(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());
        File.WriteAllText(plugin.KeyFile, "ato_abcdefgh_secret\n");

        var run = await EnrollAsync(script, plugin, "Anna");

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal(0, listener.Connections);
        Assert.True(run.Elapsed < TimeSpan.FromSeconds(3), $"took {run.Elapsed.TotalSeconds:F2} s");
        Assert.Equal("ato_abcdefgh_secret", plugin.Key);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Event_mode_sends_with_key_from_plugin_data(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        SystemMessage(await EnrollAsync(script, plugin, "Anna"));

        var run = await RunAsync(script, PreToolUse("sess-plugin-" + script), plugin.Env());

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal("", run.Stderr);
        var (sessions, _) = app.Services.GetRequiredService<OfficeState>().Live();
        Assert.Equal("sess-plugin-" + script, Assert.Single(sessions).SessionId);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Event_without_key_file_sends_nothing(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());

        var run = await RunAsync(script, PreToolUse("sess-nokey"), plugin.Env("Anna"));

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal(0, listener.Connections);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Event_401_deletes_key_file(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        SystemMessage(await EnrollAsync(script, plugin, "Anna"));
        var userId = Db(app, db => db.Users.Single(u => u.DisplayName == "Anna").Id);
        var keyId = Db(app, db => db.ApiKeys.Single(k => k.UserId == userId).Id);
        await app.Services.GetRequiredService<ApiKeyService>().RevokeAsync(keyId);

        var run = await RunAsync(script, PreToolUse("sess-revoked"), plugin.Env());

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.False(File.Exists(plugin.KeyFile), "the revoked key was not deleted");
        Assert.Equal("Anna", plugin.Name);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Reenroll_uses_stored_name_not_option(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        File.WriteAllText(plugin.NameFile, "Nowe", new UTF8Encoding(false));

        var run = await EnrollAsync(script, plugin, "Stare");

        Assert.Equal(Registered + "Nowe", SystemMessage(run));
        Assert.True(Db(app, db => db.Users.Any(u => u.DisplayName == "Nowe" && u.IsPluginAccount)));
        Assert.False(Db(app, db => db.Users.Any(u => u.DisplayName == "Stare")));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Manual_config_wins_in_plugin_mode(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());
        File.WriteAllText(plugin.KeyFile, "ato_abcdefgh_secret\n");
        Dictionary<string, string>[] manual =
        [
            new() { ["ATO_URL"] = listener.Url, ["ATO_KEY"] = "ato_manual00_secret" },
            new() { ["ATO_URL"] = listener.Url },
            new() { ["ATO_KEY"] = "ato_manual00_secret" },
        ];

        foreach (var extra in manual)
        {
            var env = plugin.Env("Anna");
            foreach (var (k, v) in extra) env[k] = v;
            File.Delete(plugin.KeyFile);
            var enroll = await RunAsync(script, SessionStart(), env, args: ["enroll"]);
            File.WriteAllText(plugin.KeyFile, "ato_abcdefgh_secret\n");
            var evt = await RunAsync(script, PreToolUse("sess-manual"), env);

            Assert.Equal(0, enroll.ExitCode);
            Assert.Equal("", enroll.Stdout);
            Assert.Equal(0, evt.ExitCode);
            Assert.Equal("", evt.Stdout);
        }
        var open = await RunAsync(script, "", manual[0].Concat(plugin.Env()).ToDictionary(), args: ["open"]);

        Assert.Equal(["Biuro działa przez ręczną konfigurację hooków – użyj strony biura."], Lines(open));
        Assert.Equal(0, listener.Connections);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_bad_code_prints_reason_and_writes_no_key(string script)
    {
        var (app, address) = StartServer(NewCode());
        using var _ = app;
        using var plugin = new Plugin(address, NewCode());

        var run = await EnrollAsync(script, plugin, "Anna");

        Assert.Equal("Biuro: zły kod zespołu – zaktualizuj plugin", SystemMessage(run));
        Assert.False(File.Exists(plugin.KeyFile));
        Assert.False(File.Exists(plugin.NameFile));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_blocked_prints_reason(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        var userId = await TestUsers.AddPluginUserAsync(app, "Anna");
        Db(app, db => db.Users.Where(u => u.Id == userId).ExecuteUpdate(s => s.SetProperty(u => u.IsActive, false)));
        using var plugin = new Plugin(address, code);

        var run = await EnrollAsync(script, plugin, "Anna");

        Assert.Equal("Biuro: konto zablokowane – skontaktuj się z administratorem", SystemMessage(run));
        Assert.False(File.Exists(plugin.KeyFile));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_without_name_asks_to_set_it(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());

        var run = await EnrollAsync(script, plugin, "   ");

        Assert.Equal("Biuro: ustaw imię w /plugin → biuro → Configure options", SystemMessage(run));
        Assert.Equal(0, listener.Connections);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Enroll_exits_0_within_5s_when_server_hangs(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());

        var run = await EnrollAsync(script, plugin, "Anna");

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal("", run.Stderr);
        Assert.True(run.Elapsed < TimeSpan.FromSeconds(3.5), $"took {run.Elapsed.TotalSeconds:F2} s");
        Assert.True(listener.Connections > 0, "the request did not reach the hanging server");
        Assert.False(File.Exists(plugin.KeyFile));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Plugin_send_title_false_leaves_out_title(string script)
    {
        using var plugin = new Plugin("http://127.0.0.1:9", NewCode());
        foreach (var off in new[] { "false", "0" })
        {
            var env = plugin.Env();
            env["ATO_DRY_RUN"] = "1";
            env["CLAUDE_PLUGIN_OPTION_SEND_TITLE"] = off;

            var run = await RunAsync(script, Fixture("prompt-with-title"), env);

            Assert.Equal(0, run.ExitCode);
            var payload = JsonDocument.Parse(Assert.Single(Lines(run))).RootElement;
            Assert.Equal("UserPromptSubmit", payload.GetProperty("event").GetString());
            Assert.False(payload.TryGetProperty("title", out _), $"title sent with send_title={off}");
        }
        var on = plugin.Env();
        on["ATO_DRY_RUN"] = "1";
        on["CLAUDE_PLUGIN_OPTION_SEND_TITLE"] = "true";
        var withTitle = JsonDocument.Parse(Assert.Single(Lines(await RunAsync(script, Fixture("prompt-with-title"), on)))).RootElement;
        Assert.Equal("Naprawa logowania", withTitle.GetProperty("title").GetString());
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Name_command_renames_and_stores_name(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        SystemMessage(await EnrollAsync(script, plugin, "Stare"));
        await TestUsers.AddUserAsync(app, "Zajęty", "Haslo1234!");
        var fake = Directory.CreateTempSubdirectory("ato-fake-claude-");
        try
        {
            // claude configure succeeds → one line
            var stdinFile = WriteFakeClaude(fake.FullName, script, exitCode: 0);
            var renamed = await RunAsync(script, "", plugin.Env(), prependPath: fake.FullName, args: ["name", "Nowe Imię"]);

            Assert.Equal(0, renamed.ExitCode);
            Assert.Equal(["Zmieniono imię w biurze na Nowe Imię"], Lines(renamed));
            Assert.Equal("Nowe Imię", plugin.Name);
            Assert.True(Db(app, db => db.Users.Any(u => u.DisplayName == "Nowe Imię" && u.IsPluginAccount)));
            Assert.Contains("display_name", File.ReadAllText(stdinFile));
            Assert.Contains("plugin configure biuro --values-stdin", File.ReadAllText(Path.Combine(fake.FullName, "args.txt")));

            // claude configure fails → hint as the second line
            WriteFakeClaude(fake.FullName, script, exitCode: 1);
            var hinted = await RunAsync(script, "", plugin.Env(), prependPath: fake.FullName, args: ["name", "Trzecie"]);

            Assert.Equal(["Zmieniono imię w biurze na Trzecie", NameHint], Lines(hinted));
            Assert.Equal("Trzecie", plugin.Name);

            // the name of a password account → taken, nothing stored
            var taken = await RunAsync(script, "", plugin.Env(), prependPath: fake.FullName, args: ["name", "zajęty"]);

            Assert.Equal(["To imię jest zajęte – wybierz inne"], Lines(taken));
            Assert.Equal("Trzecie", plugin.Name);

            var usage = await RunAsync(script, "", plugin.Env(), prependPath: fake.FullName, args: ["name"]);
            Assert.Equal(["Podaj nowe imię: /biuro:imie <nowe imię>"], Lines(usage));
        }
        finally
        {
            try { fake.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Open_command_opens_link_and_never_prints_it(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        SystemMessage(await EnrollAsync(script, plugin, "Anna"));
        var opener = WriteFakeOpener(plugin.Root, script);
        var env = plugin.Env();
        env["ATO_OPEN_WITH"] = opener;

        var run = await RunAsync(script, "", env, args: ["open"]);

        Assert.Equal(0, run.ExitCode);
        Assert.Equal([Opened], Lines(run));
        Assert.DoesNotContain("#", run.Stdout + run.Stderr);
        Assert.DoesNotContain("login/link", run.Stdout + run.Stderr);
        var url = File.ReadAllText(Path.Combine(plugin.Root, "url.txt")).Trim();
        Assert.Matches(new Regex(@"^http://127\.0\.0\.1:\d+/login/link#[A-Za-z0-9_-]{43}$"), url);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Open_command_without_key_prints_hint(string script)
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());

        var run = await RunAsync(script, "", plugin.Env(), args: ["open"]);

        Assert.Equal(0, run.ExitCode);
        Assert.Equal([NoKey], Lines(run));
        Assert.Equal(0, listener.Connections);
    }

    [Theory]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Json_values_never_reach_command_lines(string script)
    {
        // The team code and names must not show up in any process's argv (ps, /proc/*/cmdline): shims for jq /
        // python3 record their arguments, then run the real tool.
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        var shims = Directory.CreateTempSubdirectory("ato-argv-shims-");
        try
        {
            var argv = Path.Combine(shims.FullName, "argv.txt");
            var wrapped = 0;
            foreach (var tool in new[] { "jq", "python3" })
            {
                if (FindOnPath(tool) is not { } real) continue;
                WriteExecutable(Path.Combine(shims.FullName, tool),
                    $"#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{argv}'\nexec '{real}' \"$@\"\n");
                wrapped++;
            }
            WriteFakeClaude(shims.FullName, script, exitCode: 0);
            Assert.True(wrapped > 0, "neither jq nor python3 is installed");

            var enroll = await RunAsync(script, SessionStart(), plugin.Env("Zofia Argv"), prependPath: shims.FullName, args: ["enroll"]);
            var renamed = await RunAsync(script, "", plugin.Env(), prependPath: shims.FullName, args: ["name", "Nowa Argv"]);

            Assert.Equal(Registered + "Zofia Argv", SystemMessage(enroll));
            Assert.Equal("Zmieniono imię w biurze na Nowa Argv", Lines(renamed)[0]);
            var recorded = File.ReadAllText(argv);
            Assert.DoesNotContain(code, recorded);
            Assert.DoesNotContain("Zofia", recorded);
            Assert.DoesNotContain("Nowa", recorded);
        }
        finally
        {
            try { shims.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Hook_modes_read_all_of_stdin(string script)
    {
        // A hook that exits without reading stdin leaves Claude Code writing into a closed pipe.
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());
        var manual = plugin.Env("Anna");
        manual["ATO_URL"] = listener.Url;

        async Task AssertDrainedAsync(string what, Dictionary<string, string> env, params string[] args)
        {
            var run = await RunAsync(script, LargeSessionStart, env, args: args);
            Assert.Equal(0, run.ExitCode);
            Assert.False(run.StdinBroken, $"{what}: stdin was not read to the end");
        }

        await AssertDrainedAsync("event, manual setup wins", manual);
        await AssertDrainedAsync("enroll, manual setup wins", manual, "enroll");
        await AssertDrainedAsync("event without a key", plugin.Env());
        File.WriteAllText(plugin.KeyFile, "ato_abcdefgh_secret\n");
        await AssertDrainedAsync("enroll with a key", plugin.Env("Anna"), "enroll");
        Assert.Equal(0, listener.Connections);
    }

    /// <summary>A SessionStart event far larger than any pipe buffer.</summary>
    private static readonly string LargeSessionStart =
        JsonSerializer.Serialize(new { session_id = "sess-large", hook_event_name = "SessionStart", prompt = new string('x', 1 << 20) });

    [Fact]
    public void Ps1_is_pure_ascii()
    {
        var bytes = File.ReadAllBytes(Path.Combine(HooksDir, "ato-hook.ps1"));

        var offending = Array.FindIndex(bytes, b => b >= 0x80);
        Assert.True(offending < 0, $"non-ASCII byte at offset {offending}");
    }

    [HookScriptFact(Sh, WindowsOnly = true)]
    public async Task Sh_is_noop_on_windows_in_plugin_mode()
    {
        await using var listener = new SilentListener();
        using var plugin = new Plugin(listener.Url, NewCode());

        var enroll = await RunAsync(Sh, LargeSessionStart, plugin.Env("Anna"), args: ["enroll"]);
        File.WriteAllText(plugin.KeyFile, "ato_abcdefgh_secret\n");
        var evt = await RunAsync(Sh, LargeSessionStart, plugin.Env());

        Assert.Equal(0, enroll.ExitCode);
        Assert.Equal("", enroll.Stdout);
        Assert.False(enroll.StdinBroken, "enroll did not read stdin to the end");
        Assert.Equal(0, evt.ExitCode);
        Assert.Equal("", evt.Stdout);
        Assert.False(evt.StdinBroken, "the event did not read stdin to the end");
        Assert.Equal(0, listener.Connections);
        Assert.False(File.Exists(plugin.NameFile));
    }

    private static void WriteExecutable(string path, string content)
    {
        File.WriteAllText(path, content);
        if (!OperatingSystem.IsWindows())
            File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh, UnixOnly = true)]
    public async Task Name_command_configures_plugin_by_full_id_when_installed_from_marketplace(string script)
    {
        var code = NewCode();
        var (app, address) = StartServer(code);
        using var _ = app;
        using var plugin = new Plugin(address, code);
        SystemMessage(await EnrollAsync(script, plugin, "Stare"));
        // The layout Claude Code installs a plugin into: <...>/plugins/cache/<marketplace>/<plugin>/<version>/scripts.
        var root = Directory.CreateTempSubdirectory("ato-installed-");
        var fake = Directory.CreateTempSubdirectory("ato-fake-claude-");
        try
        {
            var scripts = Directory.CreateDirectory(Path.Combine(root.FullName, "plugins", "cache", "pirios-plugins", "biuro", "1.0.0", "scripts"));
            var file = script == Ps1 ? "ato-hook.ps1" : "ato-hook.sh";
            File.Copy(Path.Combine(HooksDir, file), Path.Combine(scripts.FullName, file));
            WriteFakeClaude(fake.FullName, script, exitCode: 0);

            var renamed = await RunAsync(script, "", plugin.Env(), prependPath: fake.FullName, args: ["name", "Nowe Imię"],
                scriptDir: scripts.FullName);

            Assert.Equal(["Zmieniono imię w biurze na Nowe Imię"], Lines(renamed));
            Assert.Contains("plugin configure biuro@pirios-plugins --values-stdin", File.ReadAllText(Path.Combine(fake.FullName, "args.txt")));
        }
        finally
        {
            try { root.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            try { fake.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    /// <summary>A fake <c>claude</c> that records its arguments and stdin; returns the stdin file path.</summary>
    private static string WriteFakeClaude(string dir, string script, int exitCode)
    {
        if (script == Ps1)
        {
            File.WriteAllText(Path.Combine(dir, "claude.cmd"),
                $"@echo off\r\necho %*> \"%~dp0args.txt\"\r\nfindstr \"^\" > \"%~dp0stdin.txt\"\r\nexit /b {exitCode}\r\n");
        }
        else
        {
            var path = Path.Combine(dir, "claude");
            File.WriteAllText(path,
                $"#!/bin/sh\nd=$(dirname \"$0\")\necho \"$*\" > \"$d/args.txt\"\ncat > \"$d/stdin.txt\"\nexit {exitCode}\n");
            if (!OperatingSystem.IsWindows())
                File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
        return Path.Combine(dir, "stdin.txt");
    }

    /// <summary>A fake browser that writes its only argument to <c>url.txt</c> next to itself.</summary>
    private static string WriteFakeOpener(string dir, string script)
    {
        if (script == Ps1)
        {
            var cmd = Path.Combine(dir, "opener.cmd");
            File.WriteAllText(cmd, "@echo off\r\n>\"%~dp0url.txt\" echo %~1\r\n");
            return cmd;
        }
        var sh = Path.Combine(dir, "opener.sh");
        File.WriteAllText(sh, "#!/bin/sh\nprintf '%s' \"$1\" > \"$(dirname \"$0\")/url.txt\"\n");
        if (!OperatingSystem.IsWindows())
            File.SetUnixFileMode(sh, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        return sh;
    }
}
