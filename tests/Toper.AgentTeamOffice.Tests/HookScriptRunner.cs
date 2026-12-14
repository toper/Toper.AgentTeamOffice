using System.Diagnostics;
using System.Reflection;
using System.Text;
using Xunit.Sdk;

namespace Toper.AgentTeamOffice.Tests;

// StdinBroken: the script exited before the whole stdin was written (a broken pipe for Claude Code).
public sealed record HookRun(int ExitCode, string Stdout, string Stderr, TimeSpan Elapsed, bool StdinBroken = false);

/// <summary>Runs <c>hooks/ato-hook.ps1</c> (Windows PowerShell) or <c>hooks/ato-hook.sh</c> (bash) as a separate process.</summary>
internal static class HookScriptRunner
{
    public const string Ps1 = "ps1";
    public const string Sh = "sh";

    public static readonly string RepoRoot = FindRepoRoot();

    public static readonly string HooksDir = Path.Combine(RepoRoot, "hooks");

    /// <summary>Variables of the manual setup and of the plugin that must not leak in from the test machine.</summary>
    private static readonly string[] IsolatedVariables =
    [
        "ATO_URL", "ATO_KEY", "ATO_DRY_RUN", "ATO_SEND_TITLE",
        "CLAUDE_PLUGIN_DATA", "CLAUDE_PLUGIN_ROOT", "CLAUDE_PLUGIN_OPTION_DISPLAY_NAME", "CLAUDE_PLUGIN_OPTION_SEND_TITLE",
        "ATO_PLUGIN_CONFIG", "ATO_OPEN_WITH",
    ];

    public static string FixturesDir => Path.Combine(AppContext.BaseDirectory, "HookFixtures");

    public static string[] Fixtures { get; } = Directory.GetFiles(FixturesDir, "*.json")
        .Select(Path.GetFileNameWithoutExtension).OrderBy(n => n).ToArray()!;

    public static string Fixture(string name) => File.ReadAllText(Path.Combine(FixturesDir, name + ".json"), Encoding.UTF8);

    /// <summary>Interpreter executable for the script, or null when it is not installed.</summary>
    public static string? Interpreter(string script) => script switch
    {
        Ps1 => OperatingSystem.IsWindows() ? FindOnPath("powershell.exe") : null,
        // On Windows plain "bash" may resolve to WSL; use Git Bash explicitly.
        Sh => OperatingSystem.IsWindows()
            ? Existing(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Git", "bin", "bash.exe"))
            : FindOnPath("bash"),
        _ => throw new ArgumentOutOfRangeException(nameof(script)),
    };

    /// <param name="prependPath">Directory to put first on PATH (e.g. one with a fake <c>git</c>).</param>
    /// <param name="args">Arguments of the script (plugin modes: <c>enroll</c>, <c>open</c>, <c>name &lt;imie&gt;</c>).</param>
    /// <param name="scriptDir">Directory holding a copy of the script to run instead of <c>hooks/</c>.</param>
    public static async Task<HookRun> RunAsync(string script, string stdin, IDictionary<string, string>? env = null,
        string? workingDirectory = null, string? prependPath = null, IReadOnlyList<string>? args = null,
        string? scriptDir = null)
    {
        var dir = scriptDir ?? HooksDir;
        var interpreter = Interpreter(script) ?? throw new InvalidOperationException($"No interpreter for {script}");
        var psi = new ProcessStartInfo(interpreter)
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false),
            WorkingDirectory = workingDirectory ?? Path.GetTempPath(),
        };
        if (script == Ps1)
        {
            foreach (var a in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File" }) psi.ArgumentList.Add(a);
            psi.ArgumentList.Add(Path.Combine(dir, "ato-hook.ps1"));
        }
        else if (prependPath is not null && OperatingSystem.IsWindows())
        {
            // Git Bash's bin/bash.exe puts /mingw64/bin and /usr/bin before the inherited PATH,
            // so the directory is prepended inside bash, right before the script starts.
            foreach (var a in new[] { "-c", "export PATH=\"$(cygpath -u \"$1\"):$PATH\"; exec bash \"$2\" \"${@:3}\"", "hook", prependPath })
                psi.ArgumentList.Add(a);
            psi.ArgumentList.Add(Path.Combine(dir, "ato-hook.sh").Replace('\\', '/'));
            prependPath = null;
        }
        else
        {
            psi.ArgumentList.Add(Path.Combine(dir, "ato-hook.sh").Replace('\\', '/'));
        }
        if (args is not null) foreach (var a in args) psi.ArgumentList.Add(a);
        if (prependPath is not null)
            psi.Environment["PATH"] = prependPath + Path.PathSeparator + Environment.GetEnvironmentVariable("PATH");

        foreach (var name in IsolatedVariables) psi.Environment.Remove(name);
        if (env is not null) foreach (var (k, v) in env) psi.Environment[k] = v;

        var sw = Stopwatch.StartNew();
        using var process = Process.Start(psi)!;
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        var stdinBroken = false;
        try
        {
            await process.StandardInput.WriteAsync(stdin);
            process.StandardInput.Close();
        }
        catch (IOException)
        {
            // The script exited without reading all of stdin (allowed for open / name; reported, not thrown).
            stdinBroken = true;
        }

        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        try
        {
            await process.WaitForExitAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            process.Kill(entireProcessTree: true);
            throw new TimeoutException($"{script} hook did not exit within 30 s");
        }
        sw.Stop();
        return new HookRun(process.ExitCode, await stdout, await stderr, sw.Elapsed, stdinBroken);
    }

    public static bool HasGit => FindOnPath(OperatingSystem.IsWindows() ? "git.exe" : "git") is not null;

    public static Dictionary<string, string> DryRun => new() { ["ATO_DRY_RUN"] = "1" };

    private static string? Existing(string path) => File.Exists(path) ? path : null;

    public static string? FindOnPath(string exe) =>
        (Environment.GetEnvironmentVariable("PATH") ?? "")
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Select(dir => Path.Combine(dir, exe))
            .FirstOrDefault(File.Exists);

    private static string FindRepoRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "Toper.AgentTeamOffice.slnx"))) return dir.FullName;
        }
        throw new InvalidOperationException("Repository root not found");
    }
}

/// <summary>
/// Theory data for one hook script: rows <c>(script)</c>, or <c>(script, fixture)</c> for every fixture when
/// <see cref="WithFixtures"/> is set. Rows are skipped (not failed) when the script's interpreter is missing.
/// </summary>
[AttributeUsage(AttributeTargets.Method, AllowMultiple = true)]
public sealed class HookScriptDataAttribute : DataAttribute
{
    private readonly string _script;

    public HookScriptDataAttribute(string script) => _script = script;

    public bool WithFixtures { get; set; }

    /// <summary>Also skip when <c>git</c> is not on PATH.</summary>
    public bool RequiresGit { get; set; }

    /// <summary>Skip on Windows (the plugin runs the ps1 variant there; the sh variant is a no-op).</summary>
    public bool UnixOnly { get; set; }

    public override string Skip
    {
        get => base.Skip
            ?? (UnixOnly && OperatingSystem.IsWindows() ? $"{_script} plugin mode is a no-op on Windows"
                : HookScriptRunner.Interpreter(_script) is null ? $"Interpreter for {_script} not available"
                : RequiresGit && !HookScriptRunner.HasGit ? "git not available"
                : null)!;
        set => base.Skip = value;
    }

    public override IEnumerable<object[]> GetData(MethodInfo testMethod) => WithFixtures
        ? HookScriptRunner.Fixtures.Select(f => new object[] { _script, f })
        : [[_script]];
}

/// <summary>A fact that needs the interpreter of one hook script; skipped (not failed) when it is missing.</summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class HookScriptFactAttribute : FactAttribute
{
    private readonly string _script;

    public HookScriptFactAttribute(string script) => _script = script;

    /// <summary>Run only on Windows.</summary>
    public bool WindowsOnly { get; set; }

    public override string Skip
    {
        get => base.Skip
            ?? (WindowsOnly && !OperatingSystem.IsWindows() ? "Windows only"
                : HookScriptRunner.Interpreter(_script) is null ? $"Interpreter for {_script} not available"
                : null)!;
        set => base.Skip = value;
    }
}
