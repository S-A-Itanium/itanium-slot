# deploy-amplify.ps1
# Compila el frontend y genera el ZIP para subir manualmente a AWS Amplify.
# Uso: .\deploy-amplify.ps1
#
# Requiere que frontend/.env.production tenga VITE_API_URL apuntando a CloudFront.
# Una vez generado el ZIP, subilo en Amplify -> Deployments -> Create deployment.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir     = $PSScriptRoot
$FrontendDir = Join-Path $RootDir "frontend"
$DistDir     = Join-Path $FrontendDir "dist"
$OutputZip   = Join-Path $RootDir "frontend-deploy.zip"

Write-Host ""
Write-Host "=== Amplify Deploy Builder ===" -ForegroundColor Cyan

# ── 1. Verificar que existe .env.production ────────────────────────────────────
Write-Host "`n[1/3] Verificando configuracion..." -ForegroundColor Yellow
$envProd = Join-Path $FrontendDir ".env.production"
if (-not (Test-Path $envProd)) {
    Write-Error "No se encontro frontend/.env.production. Copia frontend/.env.production.example y completa VITE_API_URL."
    exit 1
}
$apiUrl = Get-Content $envProd | Where-Object { $_ -match "VITE_API_URL" }
Write-Host "      $apiUrl" -ForegroundColor DarkGray
Write-Host "      OK" -ForegroundColor Green

# ── 2. Compilar frontend ───────────────────────────────────────────────────────
Write-Host "`n[2/3] Compilando frontend..." -ForegroundColor Yellow
Push-Location $RootDir
npm run build --workspace frontend
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "Build fallido."; exit 1 }
Pop-Location
Write-Host "      OK" -ForegroundColor Green

# ── 3. Generar ZIP ────────────────────────────────────────────────────────────
Write-Host "`n[3/3] Generando ZIP..." -ForegroundColor Yellow
if (Test-Path $OutputZip) { Remove-Item $OutputZip -Force }

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $DistDir,
    $OutputZip,
    [System.IO.Compression.CompressionLevel]::Fastest,
    $false
)

$zipSize = (Get-Item $OutputZip).Length / 1MB
Write-Host ("      frontend-deploy.zip generado ({0:F1} MB)" -f $zipSize) -ForegroundColor Green

Write-Host ""
Write-Host "=== Listo. ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Pasos siguientes:" -ForegroundColor White
Write-Host "  1. Abre Amplify -> tu app -> Deployments" -ForegroundColor DarkGray
Write-Host "  2. Click en 'Create deployment'" -ForegroundColor DarkGray
Write-Host "  3. Selecciona 'My file contains built assets'" -ForegroundColor DarkGray
Write-Host "  4. Sube frontend-deploy.zip" -ForegroundColor DarkGray
Write-Host "  5. Elige el environment 'preview'" -ForegroundColor DarkGray
Write-Host ""
