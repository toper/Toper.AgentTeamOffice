<#
.SYNOPSIS
    Kopiuje skrypty hooków (hooks/ato-hook.ps1, hooks/ato-hook.sh) do pluginu "biuro" w klonie firmowego
    repozytorium pluginów.

.DESCRIPTION
    Uruchamiaj po każdej zmianie w hooks/. Pliki są kopiowane bajt w bajt do <PluginRepo>/plugins/biuro/scripts
    (zgodność sprawdzana SHA-256). Na końcu przypomina o podbiciu "version" w plugins/biuro/.claude-plugin/plugin.json.
    Kod wyjścia 1, gdy w <PluginRepo> nie ma katalogu plugins albo kopia się różni.

.EXAMPLE
    .\tools\Sync-PluginHooks.ps1 -PluginRepo <ścieżka do klonu>
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$PluginRepo
)

$ErrorActionPreference = 'Stop'

$plugins = Join-Path $PluginRepo 'plugins'
if (-not (Test-Path -LiteralPath $plugins -PathType Container)) {
    [Console]::Error.WriteLine("Brak katalogu plugins w $PluginRepo - to nie jest klon repozytorium pluginów.")
    exit 1
}

$source = Join-Path (Split-Path -Parent $PSScriptRoot) 'hooks'
$target = Join-Path $plugins 'biuro\scripts'
$null = New-Item -ItemType Directory -Path $target -Force

foreach ($name in 'ato-hook.ps1', 'ato-hook.sh') {
    $from = Join-Path $source $name
    $to = Join-Path $target $name
    Copy-Item -LiteralPath $from -Destination $to -Force
    if ((Get-FileHash -LiteralPath $from -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $to -Algorithm SHA256).Hash) {
        [Console]::Error.WriteLine("Kopia $name różni się od oryginału.")
        exit 1
    }
    Write-Output "Skopiowano $name -> $to"
}

Write-Output 'Pamiętaj: podbij "version" w plugins/biuro/.claude-plugin/plugin.json.'
