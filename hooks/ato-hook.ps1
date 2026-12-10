# ato-hook.ps1 - Toper.AgentTeamOffice hook for Claude Code (Windows PowerShell 5.1+).
#
# Registered as an async "command" hook in ~/.claude/settings.json. Reads the hook event JSON from stdin
# and sends ONLY allow-listed metadata (event, session id, agent id/type, tool name, notification type,
# last segment of cwd, git branch, session title) to POST $env:ATO_URL/api/v1/events.
# Prompts, tool_input, tool_response, paths and commands are never read into the payload.
#
# Environment: ATO_URL, ATO_KEY; ATO_DRY_RUN=1 prints the payload (one JSON line) instead of sending it;
# ATO_SEND_TITLE=0 leaves out the session title (it may summarize the first prompt).
# The key is sent only over https; plain http is allowed only for localhost / 127.0.0.1 / ::1.
# Always exits 0 and prints nothing (outside dry-run). Request timeout 3 s, and the script as a whole
# stops waiting 4.5 s after it started (Claude Code gives async hooks 5 s).
# This file must stay pure ASCII (Windows PowerShell 5.1 reads BOM-less scripts in the ANSI code page).

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Clock = [System.Diagnostics.Stopwatch]::StartNew()

$Client = 'ps1/1.0.0'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Get-Text($obj, [string]$name) {
    # Only plain, non-empty strings are taken; objects/arrays/numbers are ignored.
    $value = $obj.PSObject.Properties[$name]
    if ($null -ne $value -and $value.Value -is [string] -and $value.Value.Length -gt 0) { return $value.Value }
    return $null
}

function Get-Folder([string]$cwd) {
    if (-not $cwd) { return $null }
    $segments = @($cwd -split '[\\/]' | Where-Object { $_ -ne '' })
    if ($segments.Count -eq 0) { return $null }
    return $segments[$segments.Count - 1]
}

function Get-Branch([string]$cwd) {
    # `git branch --show-current` run in $cwd, given at most 1 s (git can hang on network drives).
    if (-not $cwd) { return $null }
    $p = $null
    try {
        $git = @(Get-Command git -CommandType Application -ErrorAction Stop)[0].Path
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $git
        $psi.Arguments = 'branch --show-current'
        $psi.WorkingDirectory = $cwd
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardInput = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = $Utf8
        $p = [System.Diagnostics.Process]::Start($psi)
        $p.StandardInput.Close()
        $stdout = $p.StandardOutput.ReadToEndAsync()
        $null = $p.StandardError.ReadToEndAsync()
        if (-not $p.WaitForExit(1000)) {
            # Kill the whole tree: a wrapper (git.cmd, shim) may have children holding our pipes.
            try { $null = & "$env:SystemRoot\System32\taskkill.exe" /F /T /PID $p.Id 2>$null } catch { }
            try { $p.Kill() } catch { }
            return $null
        }
        if ($p.ExitCode -ne 0 -or -not $stdout.Wait(500)) { return $null }
        $branch = ($stdout.Result -split "`n")[0].Trim()
        if ($branch) { return $branch }
    } catch {
    } finally {
        if ($null -ne $p) { $p.Dispose() }
    }
    return $null
}

try {
    $stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $Utf8)
    $hook = $stdin.ReadToEnd() | ConvertFrom-Json

    $eventName = Get-Text $hook 'hook_event_name'
    if (-not $eventName) { exit 0 }
    $cwd = Get-Text $hook 'cwd'

    $payload = [ordered]@{ protocol = 1; event = $eventName }
    $fields = [ordered]@{
        sessionId = Get-Text $hook 'session_id'
        agentId   = Get-Text $hook 'agent_id'
        agentType = Get-Text $hook 'agent_type'
        tool      = Get-Text $hook 'tool_name'
        folder    = Get-Folder $cwd
    }
    if ($eventName -eq 'Notification') { $fields.notificationType = Get-Text $hook 'notification_type' }
    if ($eventName -eq 'SessionStart' -or $eventName -eq 'UserPromptSubmit') { $fields.branch = Get-Branch $cwd }
    if ($eventName -eq 'UserPromptSubmit' -and $env:ATO_SEND_TITLE -ne '0') { $fields.title = Get-Text $hook 'session_title' }
    foreach ($name in $fields.Keys) {
        if ($null -ne $fields[$name]) { $payload[$name] = $fields[$name] }
    }
    $payload.ts = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
    $payload.client = $Client

    $json = ConvertTo-Json -InputObject $payload -Compress
    $body = $Utf8.GetBytes($json)

    if ($env:ATO_DRY_RUN -eq '1') {
        $out = [Console]::OpenStandardOutput()
        $line = $Utf8.GetBytes($json + "`n")
        $out.Write($line, 0, $line.Length)
        $out.Flush()
        exit 0
    }

    if (-not $env:ATO_URL -or -not $env:ATO_KEY) { exit 0 }
    # The Bearer key must never travel in cleartext: plain http only to the local machine.
    $target = $null
    if (-not [Uri]::TryCreate($env:ATO_URL, [UriKind]::Absolute, [ref]$target)) { exit 0 }
    if ($target.Scheme -ne 'https' -and @('localhost', '127.0.0.1', '[::1]', '::1') -notcontains $target.Host) { exit 0 }

    Add-Type -AssemblyName System.Net.Http
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    # Never follow redirects: the Bearer key must not be re-sent to another location.
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $http = New-Object System.Net.Http.HttpClient -ArgumentList $handler
    $http.Timeout = [TimeSpan]::FromSeconds(3)
    $http.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $env:ATO_KEY)
    $content = New-Object System.Net.Http.ByteArrayContent -ArgumentList (, $body)
    $content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/json; charset=utf-8')
    $url = $env:ATO_URL.TrimEnd('/') + '/api/v1/events'
    # Hard bound: wait at most 3 s for the request and never past 4.5 s since the start, then exit
    # regardless of its state.
    $waitMs = [Math]::Max(0, [Math]::Min(3000, 4500 - [int]$Clock.ElapsedMilliseconds))
    $task = $http.PostAsync($url, $content)
    [void]$task.Wait([int]$waitMs)
} catch { }
exit 0
