# deploy-eb.ps1
# Compila el backend, instala dependencias de produccion y genera el ZIP para Elastic Beanstalk.
# Uso: .\deploy-eb.ps1
#
# Nota: este proyecto usa npm workspaces. El package-lock.json raiz no se sube;
# en su lugar se instala directamente en el bundle con --omit=dev.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir    = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$OutputZip  = Join-Path $RootDir "backend-deploy.zip"
$BundleDir  = Join-Path $RootDir ".eb-bundle"

Write-Host ""
Write-Host "=== EB Deploy Builder ===" -ForegroundColor Cyan

# ── 1. Compilar TypeScript ─────────────────────────────────────────────────────
Write-Host "`n[1/4] Compilando TypeScript..." -ForegroundColor Yellow
Push-Location $BackendDir
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
Pop-Location
Write-Host "      OK" -ForegroundColor Green

# ── 2. Armar el bundle en .eb-bundle ──────────────────────────────────────────
# Instalamos npm directamente en el bundle para evitar copiar 300+ MB.
Write-Host "`n[2/4] Armando bundle en .eb-bundle..." -ForegroundColor Yellow

if (Test-Path $BundleDir) { Remove-Item $BundleDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $BundleDir | Out-Null

# Copiar archivos estaticos con robocopy (rapido, maneja muchos archivos)
$staticItems = @{
    "dist"           = "dist"
    "prisma"         = "prisma"
    ".ebextensions"  = ".ebextensions"
}
foreach ($entry in $staticItems.GetEnumerator()) {
    $src = Join-Path $BackendDir $entry.Key
    $dst = Join-Path $BundleDir  $entry.Value
    if (Test-Path $src) {
        robocopy $src $dst /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
        Write-Host "      Copiado: $($entry.Key)" -ForegroundColor DarkGray
    }
}

# Copiar archivos individuales
foreach ($file in @("package.json", ".npmrc", "Procfile")) {
    $src = Join-Path $BackendDir $file
    if (Test-Path $src) {
        Copy-Item $src (Join-Path $BundleDir $file) -Force
        Write-Host "      Copiado: $file" -ForegroundColor DarkGray
    }
}

# Instalar dependencias de produccion directamente en el bundle
Write-Host "      Instalando dependencias de produccion en el bundle..." -ForegroundColor DarkGray
Push-Location $BundleDir
npm install --omit=dev
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "npm install fallido"; exit 1 }
Pop-Location
Write-Host "      OK" -ForegroundColor Green

# ── 3. Generar el ZIP ─────────────────────────────────────────────────────────
Write-Host "`n[3/4] Generando ZIP..." -ForegroundColor Yellow
if (Test-Path $OutputZip) { Remove-Item $OutputZip -Force }

# Usamos 7-Zip si esta instalado (mucho mas rapido), si no caemos en Compress-Archive
$sevenZip = @(
    "C:\Program Files\7-Zip\7z.exe",
    "C:\Program Files (x86)\7-Zip\7z.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($sevenZip) {
    Write-Host "      Usando 7-Zip..." -ForegroundColor DarkGray
    Push-Location $BundleDir
    & $sevenZip a -tzip $OutputZip . -mx=1 | Select-String "^(7-Zip|Adding|Error)" | Write-Host
    Pop-Location
} else {
    Write-Host "      Usando Compress-Archive (puede tardar varios minutos con Prisma)..." -ForegroundColor DarkGray
    Push-Location $BundleDir
    # Compress-Archive no soporta paths relativos bien desde subdirectorios;
    # usamos el shell COM de Windows que maneja mejor volumenes grandes
    $shell = New-Object -ComObject Shell.Application
    $zipFile = $shell.NameSpace($OutputZip)

    # Crear el ZIP vacio primero
    $emptyZip = [System.IO.Compression.ZipFile]
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($BundleDir, $OutputZip, [System.IO.Compression.CompressionLevel]::Fastest, $false)
    Pop-Location
}

if (-not (Test-Path $OutputZip)) { Write-Error "ZIP no generado."; exit 1 }
$zipSize = (Get-Item $OutputZip).Length / 1MB
Write-Host ("      backend-deploy.zip generado ({0:F1} MB)" -f $zipSize) -ForegroundColor Green

# ── 4. Limpiar bundle ─────────────────────────────────────────────────────────
Write-Host "`n[4/4] Limpiando .eb-bundle..." -ForegroundColor Yellow
Remove-Item $BundleDir -Recurse -Force 2>&1 | Out-Null
Write-Host "      OK" -ForegroundColor Green

Write-Host ""
Write-Host "=== Listo. Sube backend-deploy.zip a Elastic Beanstalk. ===" -ForegroundColor Cyan
Write-Host ""
