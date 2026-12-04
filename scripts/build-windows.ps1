param(
    [string]$Python,
    [switch]$SkipDependencies,
    [switch]$Debug
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (!$Python) {
    $venv = Join-Path $root "service/.venv"
    $Python = Join-Path $venv "Scripts/python.exe"
    if (!(Test-Path -LiteralPath $Python)) { python -m venv $venv }
}
$Python = (Get-Command $Python -ErrorAction Stop).Source

if (!$SkipDependencies) {
    & $Python -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
    & $Python -m pip install -r requirement.txt "pyinstaller>=6,<7"
}

Push-Location service
try {
    & $Python -m PyInstaller --noconfirm --workpath dist/.pyinstaller veilframe-service.spec
    & $Python ../scripts/check-desktop-service.py dist/veilframe-service/veilframe-service.exe
} finally {
    Pop-Location
}

Push-Location app
try {
    if (!$SkipDependencies) { npm ci }
    $arguments = @("run", "tauri", "build", "--", "--config", "src-tauri/tauri.installer.conf.json", "--features", "bundled-service")
    if ($Debug) { $arguments += "--debug" }
    npm @arguments
} finally {
    Pop-Location
}

$profile = if ($Debug) { "debug" } else { "release" }
Get-ChildItem -LiteralPath (Join-Path $root "app/src-tauri/target/$profile/bundle/nsis") -Filter "*-setup.exe" |
    Select-Object -ExpandProperty FullName
