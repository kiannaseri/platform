[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Inbox,
    [Parameter(Mandatory)][string]$Sales,
    [Parameter(Mandatory)][string]$Receivables,
    [Parameter(Mandatory)][string]$Club,
    [Parameter(Mandatory)][string]$PnlSummary,
    [Parameter(Mandatory)][string]$PnlDetail
)

$ErrorActionPreference = 'Stop'
$fileSet = [ordered]@{
    sales = @($Sales, 'گزارش کل فروش یکپارچه.xlsx')
    receivables = @($Receivables, 'مانده مطالبات مهرثمین.xlsx')
    club = @($Club, 'گزارش باشگاه مشتریان.xlsx')
    pnlSummary = @($PnlSummary, 'دیتای سود و زیان نسبی و تخمینی.xlsx')
    pnlDetail = @($PnlDetail, 'سود و زیان به تفکیک بازاریاب و کالا.xlsx')
}

$inboxPath = (Resolve-Path -LiteralPath $Inbox).Path
$batchId = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [Guid]::NewGuid().ToString('N')
$batchPath = Join-Path $inboxPath $batchId
$manifestPath = Join-Path $inboxPath 'latest.json'
$temporaryManifest = Join-Path $inboxPath "$batchId.manifest.tmp"
$hashes = [ordered]@{}

[void][System.IO.Directory]::CreateDirectory($batchPath)
foreach ($key in $fileSet.Keys) {
    $item = Get-Item -LiteralPath $fileSet[$key][0]
    if ($item.PSIsContainer -or $item.Extension -ne '.xlsx' -or $item.Length -lt 1 -or $item.Length -gt 25MB) {
        throw "Invalid workbook type or size for $key."
    }
    $name = $fileSet[$key][1]
    $destination = Join-Path $batchPath $name
    [System.IO.File]::Copy($item.FullName, $destination, $false)
    $hashes[$key] = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
}

$contents = [ordered]@{ schemaVersion = 1; batchId = $batchId; sha256 = $hashes } | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($temporaryManifest, $contents, [System.Text.UTF8Encoding]::new($false))
if ([System.IO.File]::Exists($manifestPath)) {
    [System.IO.File]::Replace($temporaryManifest, $manifestPath, [NullString]::Value)
} else {
    [System.IO.File]::Move($temporaryManifest, $manifestPath)
}
Write-Output $batchId
