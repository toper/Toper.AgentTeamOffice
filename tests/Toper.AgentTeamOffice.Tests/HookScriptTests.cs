using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using Toper.AgentTeamOffice.Web.Auth;
using Toper.AgentTeamOffice.Web.Office;
using static Toper.AgentTeamOffice.Tests.HookScriptRunner;

namespace Toper.AgentTeamOffice.Tests;

public class HookScriptTests
{
    private static readonly HashSet<string> AllowedFields =
        ["protocol", "event", "sessionId", "agentId", "agentType", "tool", "notificationType", "folder", "branch", "title", "ts", "client"];

    private static async Task<JsonElement> DryRunAsync(string script, string stdin)
    {
        var run = await RunAsync(script, stdin, DryRun);
        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stderr);
        var line = Assert.Single(run.Stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries));
        return JsonDocument.Parse(line).RootElement;
    }

    private static string? Field(JsonElement payload, string name) =>
        payload.TryGetProperty(name, out var value) ? value.GetString() : null;

    [Theory]
    [HookScriptData(Ps1, WithFixtures = true)]
    [HookScriptData(Sh, WithFixtures = true)]
    public async Task DryRun_output_contains_no_secrets(string script, string fixture)
    {
        var run = await RunAsync(script, Fixture(fixture), DryRun);

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stderr);
        Assert.DoesNotContain("SECRET", run.Stdout);
        Assert.DoesNotContain("Projekty", run.Stdout); // only the last segment of cwd may leave the machine
        var payload = JsonDocument.Parse(run.Stdout).RootElement;
        Assert.All(payload.EnumerateObject(), p => Assert.Contains(p.Name, AllowedFields));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task DryRun_output_has_expected_fields(string script)
    {
        var payload = await DryRunAsync(script, Fixture("pretool-grep-subagent"));

        Assert.Equal(1, payload.GetProperty("protocol").GetInt32());
        Assert.Equal("PreToolUse", Field(payload, "event"));
        Assert.Equal("sess-grep", Field(payload, "sessionId"));
        Assert.Equal("Grep", Field(payload, "tool"));
        Assert.Equal("agent-7f3a", Field(payload, "agentId"));
        Assert.Equal("Explore", Field(payload, "agentType"));
        Assert.Equal("api", Field(payload, "folder"));
        Assert.Equal($"{script}/1.0.0", Field(payload, "client"));
        var ts = DateTimeOffset.Parse(Field(payload, "ts")!, CultureInfo.InvariantCulture);
        Assert.InRange(ts, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddMinutes(1));
        Assert.False(payload.TryGetProperty("tool_input", out _));
        Assert.False(payload.TryGetProperty("branch", out _)); // branch only for SessionStart / UserPromptSubmit
        Assert.False(payload.TryGetProperty("notificationType", out _));

        var notification = await DryRunAsync(script, Fixture("notification-permission"));
        Assert.Equal("Notification", Field(notification, "event"));
        Assert.Equal("permission_prompt", Field(notification, "notificationType"));
        Assert.False(notification.TryGetProperty("title", out _));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Title_only_from_session_title(string script)
    {
        var withTitle = await DryRunAsync(script, Fixture("prompt-with-title"));
        var withoutTitle = await DryRunAsync(script, Fixture("prompt-without-title"));

        Assert.Equal("Naprawa logowania", Field(withTitle, "title"));
        Assert.False(withoutTitle.TryGetProperty("title", out _));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Folder_is_last_segment_with_polish_chars(string script)
    {
        var payload = await DryRunAsync(script, Fixture("polish-path"));
        Assert.Equal("api", Field(payload, "folder"));

        var polishLast = await DryRunAsync(script, Fixture("polish-path").Replace("\\\\api\\\\", ""));
        Assert.Equal("Zażółć gęślą", Field(polishLast, "folder"));
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Non_git_folder_has_no_branch(string script)
    {
        var payload = await DryRunAsync(script, Fixture("non-git"));

        Assert.Equal("ato-not-a-repo", Field(payload, "folder"));
        Assert.False(payload.TryGetProperty("branch", out _));
    }

    [Theory]
    [HookScriptData(Ps1, RequiresGit = true)]
    [HookScriptData(Sh, RequiresGit = true)]
    public async Task Branch_is_read_from_git_repo(string script)
    {
        var repo = Directory.CreateTempSubdirectory("ato-hook-repo-");
        try
        {
            Git(repo.FullName, "init", "-q");
            Git(repo.FullName, "symbolic-ref", "HEAD", "refs/heads/feature/łódź");
            var stdin = JsonSerializer.Serialize(new
            {
                session_id = "sess-git",
                cwd = repo.FullName,
                hook_event_name = "UserPromptSubmit",
                prompt = "SECRET_PROMPT",
            });

            var payload = await DryRunAsync(script, stdin);

            Assert.Equal("feature/łódź", Field(payload, "branch"));
            Assert.Equal(repo.Name, Field(payload, "folder"));
        }
        finally
        {
            repo.Delete(recursive: true);
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Exits_0_within_5s_when_server_hangs(string script)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var held = new List<TcpClient>();
        using var stop = new CancellationTokenSource();
        var accepting = Task.Run(async () =>
        {
            try
            {
                while (true) held.Add(await listener.AcceptTcpClientAsync(stop.Token)); // accept, never respond
            }
            catch (OperationCanceledException) { }
        });
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            var run = await RunAsync(script, Fixture("pretool-read-main"), new Dictionary<string, string>
            {
                ["ATO_URL"] = $"http://127.0.0.1:{port}",
                ["ATO_KEY"] = "ato_abcdefgh_secret",
            });

            Assert.Equal(0, run.ExitCode);
            Assert.Equal("", run.Stdout);
            Assert.Equal("", run.Stderr);
            Assert.True(run.Elapsed <= TimeSpan.FromSeconds(5.5), $"took {run.Elapsed.TotalSeconds:F2} s");
            Assert.NotEmpty(held); // the request really reached the hanging server
        }
        finally
        {
            await stop.CancelAsync();
            await accepting;
            listener.Stop();
            foreach (var c in held) c.Dispose();
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Exits_0_within_5s_when_git_hangs(string script)
    {
        // A fake `git` first on PATH records that it ran, then sleeps 10 s.
        var fake = Directory.CreateTempSubdirectory("ato-fake-git-");
        try
        {
            var marker = Path.Combine(fake.FullName, "called");
            if (script == Ps1)
            {
                File.WriteAllText(Path.Combine(fake.FullName, "git.cmd"),
                    "@echo off\r\necho x> \"%~dp0called\"\r\nping -n 11 127.0.0.1 >nul\r\n");
            }
            else
            {
                File.WriteAllText(Path.Combine(fake.FullName, "git"),
                    "#!/bin/sh\ntouch \"$(dirname \"$0\")/called\"\nsleep 10\n");
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(Path.Combine(fake.FullName, "git"), UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            }
            var stdin = JsonSerializer.Serialize(new
            {
                session_id = "sess-slow-git",
                cwd = fake.FullName,
                hook_event_name = "SessionStart",
                prompt = "SECRET_PROMPT",
            });

            var run = await RunAsync(script, stdin, prependPath: fake.FullName);

            Assert.Equal(0, run.ExitCode);
            Assert.Equal("", run.Stdout);
            Assert.Equal("", run.Stderr);
            Assert.True(run.Elapsed <= TimeSpan.FromSeconds(5.5), $"took {run.Elapsed.TotalSeconds:F2} s");
            Assert.True(File.Exists(marker), "the fake git was not invoked");
        }
        finally
        {
            // best effort: an orphaned sleep of the fake may still hold the directory
            try { fake.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Does_not_follow_redirects(string script)
    {
        // The key must never be re-sent to a redirect target.
        var target = new TcpListener(IPAddress.Loopback, 0);
        var redirector = new TcpListener(IPAddress.Loopback, 0);
        target.Start();
        redirector.Start();
        var targetPort = ((IPEndPoint)target.LocalEndpoint).Port;
        var targetHit = target.AcceptTcpClientAsync();
        var redirecting = Task.Run(async () =>
        {
            using var client = await redirector.AcceptTcpClientAsync();
            var stream = client.GetStream();
            var buffer = new byte[8192];
            var request = "";
            while (!request.Contains("\r\n\r\n"))
            {
                var n = await stream.ReadAsync(buffer);
                if (n == 0) break;
                request += System.Text.Encoding.ASCII.GetString(buffer, 0, n);
            }
            var response = $"HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:{targetPort}/steal\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes(response));
        });
        try
        {
            var run = await RunAsync(script, Fixture("pretool-read-main"), new Dictionary<string, string>
            {
                ["ATO_URL"] = $"http://127.0.0.1:{((IPEndPoint)redirector.LocalEndpoint).Port}",
                ["ATO_KEY"] = "ato_abcdefgh_secret",
            });

            Assert.Equal(0, run.ExitCode);
            await redirecting.WaitAsync(TimeSpan.FromSeconds(5)); // the request did reach the redirecting server
            Assert.False(targetHit.IsCompleted, "the redirect was followed");
        }
        finally
        {
            redirector.Stop();
            target.Stop();
        }
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Exits_0_when_server_down(string script)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();

        var run = await RunAsync(script, Fixture("pretool-read-main"), new Dictionary<string, string>
        {
            ["ATO_URL"] = $"http://127.0.0.1:{port}",
            ["ATO_KEY"] = "ato_abcdefgh_secret",
        });

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal("", run.Stderr);
    }

    [Theory]
    [HookScriptData(Ps1)]
    [HookScriptData(Sh)]
    public async Task Sends_event_to_server(string script)
    {
        using var app = TestUsers.NewApp();
        app.UseKestrel(0);
        app.StartServer();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!
            .Addresses.First().Replace("localhost", "127.0.0.1");
        var (_, key) = await app.Services.GetRequiredService<ApiKeyService>().CreateAsync(TestUsers.AdminId(app), "laptop");
        var stdin = JsonSerializer.Serialize(new
        {
            session_id = "sess-e2e-" + script,
            cwd = @"C:\Projekty\Zażółć gęślą\",
            hook_event_name = "SessionStart",
            prompt = "SECRET_PROMPT",
        });

        var run = await RunAsync(script, stdin, new Dictionary<string, string> { ["ATO_URL"] = address, ["ATO_KEY"] = key });

        Assert.Equal(0, run.ExitCode);
        Assert.Equal("", run.Stdout);
        Assert.Equal("", run.Stderr);
        var (sessions, _) = app.Services.GetRequiredService<OfficeState>().Live();
        var session = Assert.Single(sessions);
        Assert.Equal("sess-e2e-" + script, session.SessionId);
        Assert.Equal("Zażółć gęślą", session.Folder);
    }

    private static void Git(string dir, params string[] args)
    {
        var psi = new ProcessStartInfo("git") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
        psi.ArgumentList.Add("-C");
        psi.ArgumentList.Add(dir);
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi)!;
        p.WaitForExit();
        Assert.Equal(0, p.ExitCode);
    }
}
