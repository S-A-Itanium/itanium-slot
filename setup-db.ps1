# setup-db.ps1
# Aplica las migraciones de Prisma contra RDS y crea el primer usuario administrador.
#
# Uso normal (base de datos ya existente con datos):
#   .\setup-db.ps1 -Email tu@email.com -Name "Tu Nombre"
#
# Uso con reset (borra todo y recrea el schema desde cero — solo cuando no hay datos que conservar):
#   .\setup-db.ps1 -Email tu@email.com -Name "Tu Nombre" -Reset
#
# Requisitos:
#   - backend/.env apuntando a RDS con DATABASE_URL, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID y AWS_REGION
#   - AWS CLI configurado con credenciales validas (aws login)
#   - npm install ya corrido en la raiz del proyecto

[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Email,
    [Parameter(Mandatory)][string]$Name,
    [switch]$Reset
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
if ($Reset) {
    Write-Host "  MODO RESET: se borraran todas las tablas y se recreara el schema." -ForegroundColor Red
    Write-Host "  Presiona Ctrl+C en los proximos 5 segundos para cancelar..." -ForegroundColor Yellow
    Start-Sleep -Seconds 5
}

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

# ── 3. Aplicar schema ─────────────────────────────────────────────────────────
Write-Step "[3/4] Aplicando schema en RDS..."
Push-Location $BackendDir

if ($Reset) {
    # Reset completo: borra todo y recrea el schema desde schema.prisma
    Write-Info "Ejecutando prisma db push --force-reset..."
    npx prisma db push --force-reset
    if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "prisma db push fallido."; exit 1 }
    Write-Info "Marcando todas las migraciones como aplicadas..."
    $allMigrations = @(
        "20261212031429_init",
        "20261213000000_init",
        "20261213180000_internal_resource_room",
        "20261213220000_unlink_external_resources_from_rooms",
        "20261213230000_booking_id",
        "20261214193847_init"
    )
    foreach ($m in $allMigrations) {
        npx prisma migrate resolve --applied $m 2>&1 | Out-Null
    }
    # No correr migrate deploy — el schema ya esta aplicado por db push
} else {
    # Modo normal: registra baselines y aplica migraciones pendientes
    Write-Info "Registrando baselines..."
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
    Write-Info "Ejecutando prisma migrate deploy..."
    npx prisma migrate deploy
    if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "prisma migrate deploy fallido."; exit 1 }
}

# Ajustes de esquema aplicados en ambos modos (idempotentes)
Write-Info "Aplicando ajustes de esquema..."
$schemaFixes = @(
    "ALTER TABLE app_user ADD COLUMN IF NOT EXISTS cognito_sub TEXT UNIQUE;",
    "ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;",
    "INSERT INTO permission_matrix (permission, role, access) VALUES ('DirectAll','Administrator','DIRECT'),('DirectAll','Secretary','DIRECT'),('DirectAll','Educator','DIRECT'),('DirectAll','Student','DIRECT'),('StaffDirect_StudentReq','Administrator','DIRECT'),('StaffDirect_StudentReq','Secretary','DIRECT'),('StaffDirect_StudentReq','Educator','DIRECT'),('StaffDirect_StudentReq','Student','REQUEST'),('StaffDirectOnly','Administrator','DIRECT'),('StaffDirectOnly','Secretary','DIRECT'),('StaffDirectOnly','Educator','DIRECT'),('SecDirect_AllReq','Administrator','DIRECT'),('SecDirect_AllReq','Secretary','DIRECT'),('SecDirect_AllReq','Educator','REQUEST'),('SecDirect_AllReq','Student','REQUEST'),('SecDirect_EduReq','Administrator','DIRECT'),('SecDirect_EduReq','Secretary','DIRECT'),('SecDirect_EduReq','Educator','REQUEST'),('SecDirectOnly','Administrator','DIRECT'),('SecDirectOnly','Secretary','DIRECT') ON CONFLICT (permission, role) DO UPDATE SET access = EXCLUDED.access;"
)
foreach ($sql in $schemaFixes) {
    $sql | npx prisma db execute --stdin 2>&1 | Out-Null
}

# Aplicar funciones, triggers y restricciones desde seed.sql
Write-Info "Aplicando funciones y triggers desde seed.sql..."
npx prisma db execute --file prisma/seed.sql 2>&1 | Out-Null
Write-Ok "Schema aplicado."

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

$passwordLine = $output | Where-Object { $_ -match "temporary password" }
Write-Host ""
Write-Host "  Usuario creado:" -ForegroundColor White
Write-Host "  $passwordLine" -ForegroundColor Yellow
Write-Host ""
Write-Host "  Guarda esa contraseña. Te va a pedir cambiarla en el primer login." -ForegroundColor DarkGray

Write-Host ""
Write-Host "=== Listo. ===" -ForegroundColor Cyan
Write-Host ""
