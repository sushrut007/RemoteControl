<#
.SYNOPSIS
    Compiles the Darpan Windows Setup installer using Inno Setup 6 from build\Release.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

$isccCandidates = @(
    (Get-Command "iscc" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue),
    (Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"),
    (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
) | Where-Object { $_ -and (Test-Path $_) }

$iscc = $isccCandidates | Select-Object -First 1
if (-not $iscc) {
    throw "Inno Setup 6 (ISCC.exe) not found."
}

$versionHeader = Get-Content -Path (Join-Path $repoRoot "include\version.h") -Raw
if ($versionHeader -match 'DARPAN_VERSION_STRING\s+"([^"]+)"') {
    $ver = $Matches[1]
} else {
    $ver = "1.1.0"
}

$releaseDir = Join-Path $repoRoot "build\Release"
if (-not (Test-Path (Join-Path $releaseDir "Darpan.exe"))) {
    throw "Release build missing at $releaseDir. Build Darpan.exe in Release mode first."
}

$iss = Join-Path $repoRoot "packaging\darpan.iss"
& $iscc "/DMyAppVersion=$ver" $iss
if ($LASTEXITCODE -ne 0) {
    throw "ISCC.exe failed with exit code $LASTEXITCODE"
}

$setupExe = Join-Path $repoRoot "dist\Darpan-Setup-v$ver-x64.exe"
$sizeMb = [math]::Round((Get-Item $setupExe).Length / 1MB, 2)
Write-Host "Installer built: $setupExe ($sizeMb MB)" -ForegroundColor Green
