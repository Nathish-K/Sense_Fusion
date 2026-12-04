$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

$release = "https://github.com/Nathish-K/Sense_Fusion/releases/download/v1.0.0-rc.1"

$zip = "artifacts/sensefusion-runtime-v1.0.zip"

$expectedHash = "1EBC6D6A0A29451A65340BE80862A762E433F0BDEE773449E976DD08701A5693"

if ((Test-Path models) -or (Test-Path dataset/processed)) {
    throw "Runtime directories already exist. Use a fresh clone to avoid overwriting existing artifacts."
}

Write-Host "Preparing SenseFusion..." -ForegroundColor Cyan

New-Item -ItemType Directory -Force artifacts | Out-Null

Write-Host "Downloading trained models and datasets..."

Invoke-WebRequest `
    -Uri "$release/sensefusion-runtime-v1.0.zip" `
    -OutFile $zip `
    -UseBasicParsing

Write-Host "Verifying SHA-256 checksum..."

$actualHash = (Get-FileHash $zip -Algorithm SHA256).Hash

if ($actualHash -ne $expectedHash) {
    throw "Checksum verification failed."
}

Write-Host "Extracting runtime artifacts..."

Expand-Archive -Path $zip -DestinationPath . -Force

Write-Host "Setup completed successfully!" -ForegroundColor Green

Write-Host "Start SenseFusion using:"
Write-Host "docker compose up -d --build"
Write-Host "Open http://localhost:8080"