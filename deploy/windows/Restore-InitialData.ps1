[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$EnvironmentFile,
    [Parameter(Mandatory)][switch]$ConfirmServiceStopped
)

$ErrorActionPreference = 'Stop'
if (-not $ConfirmServiceStopped) { throw 'Stop Teashop before restoring.' }
$configuration = (Resolve-Path -LiteralPath $EnvironmentFile).Path
$backend = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../backend')).Path
Push-Location -LiteralPath $backend
try {
    & node "--env-file=$configuration" (Join-Path $PSScriptRoot 'restore-initial-data.cjs') --confirm-service-stopped
    if ($LASTEXITCODE -ne 0) { throw 'Initial data was not restored.' }
} finally {
    Pop-Location
}
