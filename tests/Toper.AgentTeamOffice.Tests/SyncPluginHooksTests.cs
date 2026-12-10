using System.Diagnostics;
using System.Text;

namespace Toper.AgentTeamOffice.Tests;

/// <summary><c>tools/Sync-PluginHooks.ps1</c> run through Windows PowerShell (Windows only).</summary>
public class SyncPluginHooksTests
{
    private static async Task<(int ExitCode, string Stdout, string Stderr)> SyncAsync(string pluginRepo)
    {
        var psi = new ProcessStartInfo(HookScriptRunner.Interpreter(HookScriptRunner.Ps1)!)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        foreach (var a in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File" }) psi.ArgumentList.Add(a);
        psi.ArgumentList.Add(Path.Combine(HookScriptRunner.RepoRoot, "tools", "Sync-PluginHooks.ps1"));
        psi.ArgumentList.Add("-PluginRepo");
        psi.ArgumentList.Add(pluginRepo);
        using var process = Process.Start(psi)!;
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await process.WaitForExitAsync(cts.Token);
        return (process.ExitCode, await stdout, await stderr);
    }

    [HookScriptFact(HookScriptRunner.Ps1, WindowsOnly = true)]
    public async Task Copies_scripts_byte_identical_and_reminds_about_version()
    {
        var repo = Directory.CreateTempSubdirectory("ato-plugin-repo-");
        try
        {
            Directory.CreateDirectory(Path.Combine(repo.FullName, "plugins"));
            var scripts = Path.Combine(repo.FullName, "plugins", "biuro", "scripts");
            Directory.CreateDirectory(scripts);
            File.WriteAllText(Path.Combine(scripts, "ato-hook.sh"), "stara wersja", Encoding.UTF8);

            var (exitCode, stdout, _) = await SyncAsync(repo.FullName);

            Assert.Equal(0, exitCode);
            foreach (var name in new[] { "ato-hook.ps1", "ato-hook.sh" })
            {
                Assert.Equal(File.ReadAllBytes(Path.Combine(HookScriptRunner.HooksDir, name)), File.ReadAllBytes(Path.Combine(scripts, name)));
            }
            Assert.Contains("version", stdout);
            Assert.Contains("plugin.json", stdout);
        }
        finally
        {
            repo.Delete(recursive: true);
        }
    }

    [HookScriptFact(HookScriptRunner.Ps1, WindowsOnly = true)]
    public async Task Fails_without_plugins_dir()
    {
        var repo = Directory.CreateTempSubdirectory("ato-plugin-repo-");
        try
        {
            var (exitCode, _, _) = await SyncAsync(repo.FullName);

            Assert.Equal(1, exitCode);
            Assert.False(Directory.Exists(Path.Combine(repo.FullName, "plugins")));
        }
        finally
        {
            repo.Delete(recursive: true);
        }
    }
}
