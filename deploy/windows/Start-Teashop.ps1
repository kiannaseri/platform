[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$EnvironmentFile
)

$ErrorActionPreference = 'Stop'
$secretFile = (Resolve-Path -LiteralPath $EnvironmentFile).Path
$backend = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../backend')).Path
$entry = Join-Path $backend 'dist/index.js'
if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Build Teashop before starting the service.' }
Push-Location -LiteralPath $backend
try {
    & node "--env-file=$secretFile" $entry
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
