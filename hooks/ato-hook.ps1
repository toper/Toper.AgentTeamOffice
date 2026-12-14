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
#
# Plugin mode (Claude Code plugin "biuro"): on only when CLAUDE_PLUGIN_DATA is not empty; without it everything
# above holds unchanged. Usage: ato-hook.ps1 [mode]
#   (no mode)    hook event, sent with the key from $CLAUDE_PLUGIN_DATA/klucz (no key file = nothing is sent);
#                401 deletes the key file (only if it still holds that key), so the next SessionStart enrolls again
#   enroll       SessionStart: without a key file, POST /api/v1/enroll and store the key; prints at most one
#                JSON line {"systemMessage": "..."} (nothing on a network error or timeout)
#   open         /biuro:otworz - asks for a one-time login link and opens it in the default browser; the link
#                is never printed (the output reaches the model's context); prints one line of text
#   name <name>  /biuro:imie - PUT /api/v1/me/name, stores the name, then (best effort, 3 s) updates the
#                plugin option: claude plugin configure <id> --values-stdin (id: biuro@<marketplace> when installed from
#                a marketplace, else biuro); prints one or two lines of text
# Configuration: JSON {"url": "https://...", "enrollCode": "..."} from $env:ATO_PLUGIN_CONFIG, by default
# <script dir>/../config.json; missing or unreadable = exit 0 without output.
# Files in CLAUDE_PLUGIN_DATA: klucz (the key, one line), imie (the registered name, UTF-8 without BOM);
# they inherit the ACL of the user profile.
# Environment: CLAUDE_PLUGIN_OPTION_DISPLAY_NAME (name for the first enrollment only; later the stored one wins),
# CLAUDE_PLUGIN_OPTION_SEND_TITLE (false / 0 = no session title, like ATO_SEND_TITLE=0), ATO_DRY_RUN=1 as above,
# ATO_OPEN_WITH (tests only: program that gets the link as its only argument instead of the browser).
# The manual setup wins: with ATO_URL or ATO_KEY set, plugin mode exits 0 without network and without output
# (open / name print one line pointing to the office page). Enrollment waits at most 2 s for the server, other
# requests 3 s, and nothing waits past 4.5 s since the start.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Clock = [System.Diagnostics.Stopwatch]::StartNew()

$Client = 'ps1/1.0.0'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$ScriptArgs = @($args)
$ScriptDir = $PSScriptRoot
$PluginData = $env:CLAUDE_PLUGIN_DATA

function Get-Text($obj, [string]$name) {
    # Only plain, non-empty strings are taken; objects/arrays/numbers are ignored.
    if ($null -eq $obj) { return $null }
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

function Get-Payload([bool]$sendTitle) {
    # Reads the hook event from stdin; returns the allow-listed payload as one JSON line ($null without an event name).
    $stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $Utf8)
    $hook = $stdin.ReadToEnd() | ConvertFrom-Json

    $eventName = Get-Text $hook 'hook_event_name'
    if (-not $eventName) { return $null }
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
    if ($eventName -eq 'UserPromptSubmit' -and $sendTitle) { $fields.title = Get-Text $hook 'session_title' }
    foreach ($name in $fields.Keys) {
        if ($null -ne $fields[$name]) { $payload[$name] = $fields[$name] }
    }
    $payload.ts = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
    $payload.client = $Client

    return ConvertTo-Json -InputObject $payload -Compress
}

function Write-Line([string]$text) {
    # UTF-8 without BOM whatever the console code page is.
    $out = [Console]::OpenStandardOutput()
    $line = $Utf8.GetBytes($text + "`n")
    $out.Write($line, 0, $line.Length)
    $out.Flush()
}

# ---- Plugin mode -------------------------------------------------------------------------------------------

function U([string]$s) {
    # Turns \uXXXX into characters: messages are Polish while this file stays pure ASCII.
    return [regex]::Replace($s, '\\u([0-9a-fA-F]{4})', { param($m) [string][char][Convert]::ToInt32($m.Groups[1].Value, 16) })
}

$Msg = @{
    Registered   = 'Zarejestrowano w biurze jako {0}'
    BadCode      = 'Biuro: z\u0142y kod zespo\u0142u \u2013 zaktualizuj plugin'
    Blocked      = 'Biuro: konto zablokowane \u2013 skontaktuj si\u0119 z administratorem'
    NameTaken    = 'Biuro: imi\u0119 {0} jest zaj\u0119te przez konto z has\u0142em \u2013 zmie\u0144 je w /plugin'
    Disabled     = 'Biuro: rejestracja jest wy\u0142\u0105czona na serwerze'
    BadName      = 'Biuro: nieprawid\u0142owe imi\u0119 \u2013 zmie\u0144 je w /plugin'
    NoName       = 'Biuro: ustaw imi\u0119 w /plugin \u2192 biuro \u2192 Configure options'
    EnrollFailed = 'Biuro: rejestracja nie powiod\u0142a si\u0119 (HTTP {0}), spr\u00f3buj\u0119 przy nast\u0119pnej sesji'
    Opened       = 'Otworzy\u0142em biuro w przegl\u0105darce'
    NoKey        = 'Brak rejestracji w biurze \u2013 zacznij now\u0105 sesj\u0119 Claude Code'
    OpenFailed   = 'Nie uda\u0142o si\u0119 otworzy\u0107 biura \u2013 spr\u00f3buj ponownie'
    Renamed      = 'Zmieniono imi\u0119 w biurze na {0}'
    RenameHint   = 'Zmie\u0144 te\u017c imi\u0119 w /plugin \u2192 biuro \u2192 Configure options.'
    RenameTaken  = 'To imi\u0119 jest zaj\u0119te \u2013 wybierz inne'
    RenameDenied = 'Zmiana imienia dzia\u0142a tylko dla kont z pluginu'
    RenameUsage  = 'Podaj nowe imi\u0119: /biuro:imie <nowe imi\u0119>'
    RenameFailed = 'Nie uda\u0142o si\u0119 zmieni\u0107 imienia \u2013 spr\u00f3buj ponownie'
    Manual       = 'Biuro dzia\u0142a przez r\u0119czn\u0105 konfiguracj\u0119 hook\u00f3w \u2013 u\u017cyj strony biura.'
}

$KeyPattern = '^ato_[A-Za-z0-9_-]+$'
$Http = $null

function Write-SystemMessage([string]$text) {
    Write-Line (ConvertTo-Json -InputObject @{ systemMessage = $text } -Compress)
}

function Get-PluginFile([string]$name) {
    $path = [IO.Path]::Combine($PluginData, $name)
    if (-not [IO.File]::Exists($path)) { return '' }
    return [IO.File]::ReadAllText($path, $Utf8).Trim()
}

function Set-PluginFile([string]$name, [string]$text) {
    [void][IO.Directory]::CreateDirectory($PluginData)
    [IO.File]::WriteAllText([IO.Path]::Combine($PluginData, $name), $text, $Utf8)
}

function Get-Key {
    $key = Get-PluginFile 'klucz'
    if ($key -cmatch $KeyPattern) { return $key }
    return ''
}

function Test-SecureUrl([string]$url) {
    # The key and the enrollment code travel only over https; plain http only to the local machine.
    $target = $null
    if (-not $url -or -not [Uri]::TryCreate($url, [UriKind]::Absolute, [ref]$target)) { return $false }
    if ($target.Scheme -eq 'https') { return $true }
    return $target.Scheme -eq 'http' -and @('localhost', '127.0.0.1', '[::1]', '::1') -contains $target.Host
}

function Get-PluginConfig {
    # @{ Url; Code } from config.json, or $null when it is missing, unreadable or its url is not allowed.
    $path = $env:ATO_PLUGIN_CONFIG
    if (-not $path) { $path = [IO.Path]::Combine($ScriptDir, '..', 'config.json') }
    try { $config = [IO.File]::ReadAllText($path, $Utf8) | ConvertFrom-Json } catch { return $null }
    $url = Get-Text $config 'url'
    if (-not (Test-SecureUrl $url)) { return $null }
    return @{ Url = $url.TrimEnd('/'); Code = Get-Text $config 'enrollCode' }
}

function Get-WaitMs([int]$limitMs) {
    # Never past 4.5 s since the start of the script.
    return [int][Math]::Max(0, [Math]::Min($limitMs, 4500 - $Clock.ElapsedMilliseconds))
}

function Invoke-Office([string]$method, [string]$url, [string]$json, [string]$key, [int]$timeoutMs) {
    # @{ Status; Body } when the response arrived in time (Body = parsed JSON or $null), else $null.
    try {
        if ($null -eq $script:Http) {
            Add-Type -AssemblyName System.Net.Http
            [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
            # Never follow redirects: the key and the code must not be re-sent to another location.
            $handler = New-Object System.Net.Http.HttpClientHandler
            $handler.AllowAutoRedirect = $false
            $script:Http = New-Object System.Net.Http.HttpClient -ArgumentList $handler
            $script:Http.Timeout = [TimeSpan]::FromSeconds(3)
        }
        $request = New-Object System.Net.Http.HttpRequestMessage -ArgumentList (New-Object System.Net.Http.HttpMethod -ArgumentList $method), $url
        if ($key) { $request.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $key) }
        $request.Content = New-Object System.Net.Http.ByteArrayContent -ArgumentList (, $Utf8.GetBytes($json))
        $request.Content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/json; charset=utf-8')
        $task = $script:Http.SendAsync($request)
        if (-not $task.Wait((Get-WaitMs $timeoutMs))) { return $null }
        $response = $task.Result
        $result = @{ Status = [int]$response.StatusCode; Body = $null }
        $read = $response.Content.ReadAsByteArrayAsync()
        if ($read.Wait((Get-WaitMs $timeoutMs))) {
            try { $result.Body = $Utf8.GetString($read.Result) | ConvertFrom-Json } catch { }
        }
        return $result
    } catch {
        return $null
    }
}

function Send-PluginEvent {
    $dryRun = $env:ATO_DRY_RUN -eq '1'
    if (-not $dryRun) {
        $config = Get-PluginConfig
        $key = Get-Key
        # No key yet (enrollment happens at SessionStart): nothing is sent.
        if (-not $config -or -not $key) { return }
    }
    $sendTitle = $env:ATO_SEND_TITLE -ne '0' -and @('false', '0') -notcontains $env:CLAUDE_PLUGIN_OPTION_SEND_TITLE
    $json = Get-Payload $sendTitle
    if (-not $json) { return }
    if ($dryRun) { Write-Line $json; return }

    $response = Invoke-Office 'POST' ($config.Url + '/api/v1/events') $json $key 3000
    # 401 = the key was revoked: drop it (unless a newer one was written meanwhile); by design re-enrollment
    # happens only at the next SessionStart (enroll mode), so tool hooks are never slowed down.
    if ($null -ne $response -and $response.Status -eq 401 -and (Get-Key) -ceq $key) {
        Remove-Item -LiteralPath ([IO.Path]::Combine($PluginData, 'klucz')) -Force
    }
}

function Register-Plugin {
    if (Get-Key) { return }
    $config = Get-PluginConfig
    if (-not $config -or -not $config.Code) { return }
    # The stored name wins over the plugin option: the option is only for the first enrollment.
    $name = Get-PluginFile 'imie'
    if (-not $name) { $name = "$env:CLAUDE_PLUGIN_OPTION_DISPLAY_NAME".Trim() }
    if (-not $name) { Write-SystemMessage (U $Msg.NoName); return }
    $machine = "$env:COMPUTERNAME"
    if ($machine.Length -gt 40) { $machine = $machine.Substring(0, 40) }

    $body = ConvertTo-Json -InputObject ([ordered]@{ code = $config.Code; displayName = $name; machine = $machine }) -Compress
    $response = Invoke-Office 'POST' ($config.Url + '/api/v1/enroll') $body '' 2000
    # Network error or timeout: silent, the next session tries again.
    if ($null -eq $response) { return }
    $status = $response.Status
    $reason = Get-Text $response.Body 'error'
    $key = Get-Text $response.Body 'key'
    if ($status -ge 200 -and $status -lt 300 -and $key -cmatch $KeyPattern) {
        $registered = Get-Text $response.Body 'displayName'
        if (-not $registered) { $registered = $name }
        Set-PluginFile 'klucz' ($key + "`n")
        Set-PluginFile 'imie' $registered
        Write-SystemMessage ((U $Msg.Registered) -f $registered)
    } elseif ($status -eq 403 -and $reason -eq 'bad_code') {
        Write-SystemMessage (U $Msg.BadCode)
    } elseif ($status -eq 403 -and $reason -eq 'blocked') {
        Write-SystemMessage (U $Msg.Blocked)
    } elseif ($status -eq 409) {
        Write-SystemMessage ((U $Msg.NameTaken) -f $name)
    } elseif ($status -eq 404) {
        Write-SystemMessage (U $Msg.Disabled)
    } elseif ($status -eq 400) {
        Write-SystemMessage (U $Msg.BadName)
    } else {
        Write-SystemMessage ((U $Msg.EnrollFailed) -f $status)
    }
}

function Start-Browser([string]$url) {
    # $true when the link was handed to the browser (or to ATO_OPEN_WITH, which must exit 0 within 3 s).
    $p = $null
    try {
        if (-not $env:ATO_OPEN_WITH) {
            Start-Process -FilePath $url
            return $true
        }
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $env:ATO_OPEN_WITH
        $psi.Arguments = '"' + $url + '"'
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $p = [System.Diagnostics.Process]::Start($psi)
        $null = $p.StandardOutput.ReadToEndAsync()
        $null = $p.StandardError.ReadToEndAsync()
        if (-not $p.WaitForExit(3000)) {
            try { $p.Kill() } catch { }
            return $false
        }
        return $p.ExitCode -eq 0
    } catch {
        return $false
    } finally {
        if ($null -ne $p) { $p.Dispose() }
    }
}

function Open-Office {
    $config = Get-PluginConfig
    if (-not $config) { return }
    $key = Get-Key
    if (-not $key) { Write-Line (U $Msg.NoKey); return }
    $response = Invoke-Office 'POST' ($config.Url + '/api/v1/login-link') '{}' $key 3000
    $url = $null
    if ($null -ne $response -and $response.Status -eq 200) { $url = Get-Text $response.Body 'url' }
    # The link carries a one-time login token: it is never printed (the output lands in the model's context).
    if ($url -cmatch '^https?://[^\s"]+$' -and (Start-Browser $url)) {
        Write-Line (U $Msg.Opened)
    } else {
        Write-Line (U $Msg.OpenFailed)
    }
}

function Get-PluginId {
    # "<plugin>@<marketplace>" when the script runs from an installed copy
    # (<...>/plugins/cache/<marketplace>/<plugin>/<version>/scripts): newer Claude Code wants the full id.
    # Anywhere else (a repository checkout) the plain name "biuro".
    try {
        $version = [IO.Directory]::GetParent($ScriptDir)
        $plugin = $version.Parent
        $market = $plugin.Parent
        $cache = $market.Parent
        if ($null -ne $cache -and $cache.Name -eq 'cache' -and $null -ne $cache.Parent -and $cache.Parent.Name -eq 'plugins' -and
            $plugin.Name -match '^[A-Za-z0-9._-]+$' -and $market.Name -match '^[A-Za-z0-9._-]+$') {
            return $plugin.Name + '@' + $market.Name
        }
    } catch { }
    return 'biuro'
}

function Set-PluginDisplayName([string]$name) {
    # Best effort: claude plugin configure <id> --values-stdin, given at most 3 s; $true on exit code 0.
    $p = $null
    try {
        $claude = @(Get-Command claude -CommandType Application -ErrorAction Stop)[0].Path
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $claude
        $psi.Arguments = 'plugin configure ' + (Get-PluginId) + ' --values-stdin'
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardInput = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $p = [System.Diagnostics.Process]::Start($psi)
        $null = $p.StandardOutput.ReadToEndAsync()
        $null = $p.StandardError.ReadToEndAsync()
        $values = $Utf8.GetBytes((ConvertTo-Json -InputObject @{ display_name = $name } -Compress))
        $p.StandardInput.BaseStream.Write($values, 0, $values.Length)
        $p.StandardInput.Close()
        if (-not $p.WaitForExit(3000)) {
            try { $null = & "$env:SystemRoot\System32\taskkill.exe" /F /T /PID $p.Id 2>$null } catch { }
            try { $p.Kill() } catch { }
            return $false
        }
        return $p.ExitCode -eq 0
    } catch {
        return $false
    } finally {
        if ($null -ne $p) { $p.Dispose() }
    }
}

function Rename-Plugin {
    $newName = (@($ScriptArgs | Select-Object -Skip 1) -join ' ').Trim()
    if (-not $newName) { Write-Line (U $Msg.RenameUsage); return }
    $config = Get-PluginConfig
    if (-not $config) { return }
    $key = Get-Key
    if (-not $key) { Write-Line (U $Msg.NoKey); return }

    $body = ConvertTo-Json -InputObject @{ displayName = $newName } -Compress
    $response = Invoke-Office 'PUT' ($config.Url + '/api/v1/me/name') $body $key 3000
    $status = 0
    if ($null -ne $response) { $status = $response.Status }
    if ($status -eq 200) {
        $stored = Get-Text $response.Body 'displayName'
        if (-not $stored) { $stored = $newName }
        Set-PluginFile 'imie' $stored
        Write-Line ((U $Msg.Renamed) -f $stored)
        if (-not (Set-PluginDisplayName $stored)) { Write-Line (U $Msg.RenameHint) }
    } elseif ($status -eq 409) {
        Write-Line (U $Msg.RenameTaken)
    } elseif ($status -eq 403) {
        Write-Line (U $Msg.RenameDenied)
    } else {
        Write-Line (U $Msg.RenameFailed)
    }
}

function Invoke-Plugin {
    $mode = ''
    if ($ScriptArgs.Count -gt 0) { $mode = [string]$ScriptArgs[0] }
    try {
        if ($env:ATO_URL -or $env:ATO_KEY) {
            # The manual setup (settings.json) wins: its own hook entries send the events.
            if ($mode -eq 'open' -or $mode -eq 'name') { Write-Line (U $Msg.Manual) }
            return
        }
        if ($mode -eq '') { Send-PluginEvent }
        elseif ($mode -eq 'enroll') { Register-Plugin }
        elseif ($mode -eq 'open') { Open-Office }
        elseif ($mode -eq 'name') { Rename-Plugin }
    } finally {
        # Hook modes (event, enroll) read stdin to the end on every path, so Claude Code never writes into a
        # closed pipe. open / name are slash commands, not hooks: their stdin is left alone.
        if ($mode -eq '' -or $mode -eq 'enroll') {
            try { [Console]::OpenStandardInput().CopyTo([IO.Stream]::Null) } catch { }
        }
    }
}

try {
    if ($PluginData) { Invoke-Plugin; exit 0 }

    $json = Get-Payload ($env:ATO_SEND_TITLE -ne '0')
    if (-not $json) { exit 0 }
    $body = $Utf8.GetBytes($json)

    if ($env:ATO_DRY_RUN -eq '1') {
        Write-Line $json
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
