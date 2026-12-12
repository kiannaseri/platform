[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$backend = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../backend')).Path
$secret = Read-Host 'Enter the new Teashop Owner password (minimum 12 characters)' -AsSecureString
if ($secret.Length -lt 12) { throw 'Use an Owner password with at least 12 characters.' }
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    $base64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($password))
    $script = @'
const fs = require('node:fs');
const {randomBytes} = require('node:crypto');
const bcrypt = require('bcryptjs');
const password = Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64').toString('utf8');
if (Buffer.byteLength(password,'utf8') > 72) throw new Error('Bcrypt passwords must be at most 72 UTF-8 bytes.');
console.log('OWNER_PASSWORD_HASH=' + bcrypt.hashSync(password,12));
console.log('JWT_SECRET=' + randomBytes(48).toString('hex'));
'@
    Push-Location -LiteralPath $backend
    try {
        $base64 | & node -e $script
        if ($LASTEXITCODE -ne 0) { throw 'Secret generation failed.' }
    } finally { Pop-Location }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
    Remove-Variable password,base64 -ErrorAction SilentlyContinue
}
