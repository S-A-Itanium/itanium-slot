# setup-db.ps1
# Aplica las migraciones de Prisma contra RDS y crea el primer usuario administrador.
# Uso: .\setup-db.ps1 -Email tu@email.com -Name "Tu Nombre"
#
# Requisitos:
#   - backend/.env apuntando a RDS con DATABASE_URL, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID y AWS_REGION
#   - AWS CLI configurado con credenciales validas (aws login)
#   - npm install ya corrido en la raiz del proyecto

[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Email,
    [Parameter(Mandatory)][string]$Name
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir    = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"

function Write-Step([string]$text) { Write-Host "`n$text" -ForegroundColor Cyan }
function Write-Ok([string]$text)   { Write-Host "  OK  $text" -ForegroundColor Green }
function Write-Info([string]$text) { Write-Host "  >>  $text" -ForegroundColor DarkGray }

Write-Host ""
Write-Host "=== DB Setup ===" -ForegroundColor Cyan

# ── 1. Verificar que existe backend/.env ──────────────────────────────────────
Write-Step "[1/4] Verificando backend/.env..."
$envFile = Join-Path $BackendDir ".env"
if (-not (Test-Path $envFile)) {
    Write-Error "No se encontro backend/.env. Copialo desde backend/.env.example y completalo con los datos de RDS y Cognito."
    exit 1
}
$envContent = Get-Content $envFile -Raw
foreach ($key in @("DATABASE_URL", "COGNITO_USER_POOL_ID", "COGNITO_CLIENT_ID", "AWS_REGION")) {
    if ($envContent -notmatch $key) {
        Write-Error "Falta $key en backend/.env."
        exit 1
    }
}
Write-Ok "backend/.env encontrado con todas las variables."

# ── 2. Compilar el backend ────────────────────────────────────────────────────
Write-Step "[2/4] Compilando backend..."
Push-Location $BackendDir
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "Build fallido."; exit 1 }
Pop-Location
Write-Ok "Build completado."

# ── 3. Aplicar migraciones ────────────────────────────────────────────────────
Write-Step "[3/4] Aplicando migraciones en RDS..."
Push-Location $BackendDir

# Marcar las migraciones anteriores como aplicadas (por si no están registradas)
# Estas son migraciones de baseline con SQL vacío: se registran sin ejecutarlas.
$baselines = @(
    "20261212031429_init",
    "20261213000000_init",
    "20261213180000_internal_resource_room",
    "20261213220000_unlink_external_resources_from_rooms",
    "20261213230000_booking_id"
)
foreach ($m in $baselines) {
    npx prisma migrate resolve --applied $m 2>&1 | Out-Null
}

# Aplicar las migraciones con SQL que aún no estén aplicadas
Write-Info "Ejecutando prisma migrate deploy..."
npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "prisma migrate deploy fallido."; exit 1 }
Write-Ok "Migraciones aplicadas."

Pop-Location

# ── 4. Crear usuario administrador ───────────────────────────────────────────
Write-Step "[4/4] Creando usuario administrador..."
Push-Location $BackendDir
$output = npm run users -- admin $Email "`"$Name`"" 2>&1
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    Write-Error "No se pudo crear el usuario admin. Verificá que las credenciales de AWS y Cognito sean correctas."
    exit 1
}
Pop-Location

# Mostrar solo la linea con la contraseña temporal
$passwordLine = $output | Where-Object { $_ -match "temporary password" }
Write-Host ""
Write-Host "  Usuario creado:" -ForegroundColor White
Write-Host "  $passwordLine" -ForegroundColor Yellow
Write-Host ""
Write-Host "  Guardá esa contraseña. Te va a pedir cambiarla en el primer login." -ForegroundColor DarkGray

Write-Host ""
Write-Host "=== Listo. ===" -ForegroundColor Cyan
Write-Host ""
