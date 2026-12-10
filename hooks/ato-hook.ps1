# ato-hook.ps1 - Toper.AgentTeamOffice hook for Claude Code (Windows PowerShell 5.1+).
#
# Registered as an async "command" hook in ~/.claude/settings.json. Reads the hook event JSON from stdin
# and sends ONLY allow-listed metadata (event, session id, agent id/type, tool name, notification type,
# last segment of cwd, git branch, session title) to POST $env:ATO_URL/api/v1/events.
# Prompts, tool_input, tool_response, paths and commands are never read into the payload.
#
# Environment: ATO_URL, ATO_KEY; ATO_DRY_RUN=1 prints the payload (one JSON line) instead of sending it.
# Always exits 0 and prints nothing (outside dry-run). Request timeout 3 s; the script never waits longer.
# This file must stay pure ASCII (Windows PowerShell 5.1 reads BOM-less scripts in the ANSI code page).

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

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
    if (-not $cwd) { return $null }
    try {
        $ErrorActionPreference = 'Continue'
        try { [Console]::OutputEncoding = $Utf8 } catch { }
        $out = & git -C $cwd branch --show-current 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        $branch = ([string](@($out) | Select-Object -First 1)).Trim()
        if ($branch) { return $branch }
    } catch { }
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
    if ($eventName -eq 'UserPromptSubmit') { $fields.title = Get-Text $hook 'session_title' }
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

    Add-Type -AssemblyName System.Net.Http
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $http = New-Object System.Net.Http.HttpClient
    $http.Timeout = [TimeSpan]::FromSeconds(3)
    $http.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $env:ATO_KEY)
    $content = New-Object System.Net.Http.ByteArrayContent -ArgumentList (, $body)
    $content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/json; charset=utf-8')
    $url = $env:ATO_URL.TrimEnd('/') + '/api/v1/events'
    # Hard bound: wait at most 3 s for the request, then exit regardless of its state.
    $task = $http.PostAsync($url, $content)
    [void]$task.Wait(3000)
} catch { }
exit 0
