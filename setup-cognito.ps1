# setup-cognito.ps1
#
# Creates (or updates) the Cognito User Pool and App Client for Itanium Slot and
# writes the resulting IDs into backend/.env and frontend/.env.
#
# Run this once before starting the application for the first time, and re-run it
# whenever you need to repair a misconfigured client (e.g. missing auth flows or an
# accidentally added client secret).
#
# Usage:
#   .\setup-cognito.ps1                        # deploy/update the CloudFormation stack
#   .\setup-cognito.ps1 -FixClientOnly         # only fix auth flows on the existing client
#   .\setup-cognito.ps1 -Region eu-west-1      # use a specific region
#
# Requirements:
#   - AWS CLI installed and configured (aws configure, or a valid AWS_PROFILE / role)
#   - PowerShell 5.1 or newer

[CmdletBinding()]
param(
    # Apply only the update-user-pool-client fix without touching the CloudFormation stack.
    [switch]$FixClientOnly,

    # AWS region.  Falls back to AWS_REGION / AWS_DEFAULT_REGION, then us-east-2.
    [string]$Region = $(
        if ($env:AWS_REGION)         { $env:AWS_REGION }
        elseif ($env:AWS_DEFAULT_REGION) { $env:AWS_DEFAULT_REGION }
        else                         { 'us-east-2' }
    ),

    # CloudFormation stack name.
    [string]$StackName = 'itanium-slot-auth'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir     = $PSScriptRoot
$BackendEnv  = Join-Path $RootDir 'backend'  '.env'
$FrontendEnv = Join-Path $RootDir 'frontend' '.env'

# ── helpers ───────────────────────────────────────────────────────────────────

function Write-Step([string]$text) { Write-Host "`n$text" -ForegroundColor Cyan }
function Write-Ok([string]$text)   { Write-Host "  OK  $text" -ForegroundColor Green }
function Write-Info([string]$text) { Write-Host "  >>  $text" -ForegroundColor DarkGray }

function Confirm-AwsCli
{
    if (-not (Get-Command aws -ErrorAction SilentlyContinue))
    {
        Write-Error 'AWS CLI not found.  Install it from https://aws.amazon.com/cli/ and run aws configure.'
        exit 1
    }
}

function Get-StackOutput([string]$Key)
{
    $value = aws cloudformation describe-stacks `
        --stack-name $StackName `
        --region $Region `
        --query "Stacks[0].Outputs[?OutputKey=='$Key'].OutputValue" `
        --output text 2>&1

    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($value))
    {
        Write-Error "Could not read '$Key' from stack '$StackName'.  Make sure the stack exists in region $Region."
        exit 1
    }
    return $value.Trim()
}

# Replace or add a KEY=VALUE line in an .env file (keeps other lines intact).
function Set-EnvVar([string]$File, [string]$Key, [string]$Value)
{
    if (-not (Test-Path $File))
    {
        Write-Error ".env file not found: $File`nCreate it first (e.g. Copy-Item backend/.env.example backend/.env)."
        exit 1
    }

    $lines   = Get-Content $File
    $escaped = [regex]::Escape($Key)
    $found   = $false
    $updated = $lines | ForEach-Object {
        if ($_ -match "^\s*$escaped\s*=")
        {
            $found = $true
            "$Key=$Value"
        }
        else { $_ }
    }
    if (-not $found) { $updated += "$Key=$Value" }
    $updated | Set-Content $File -Encoding UTF8
    Write-Info "$Key written to $(Split-Path $File -Leaf)"
}

# ── required auth flows ───────────────────────────────────────────────────────

$RequiredFlows = @(
    'ALLOW_USER_PASSWORD_AUTH'   # password-based sign-in used by the frontend
    'ALLOW_REFRESH_TOKEN_AUTH'   # token renewal
    'ALLOW_USER_SRP_AUTH'        # recommended fallback
)

function Update-ClientAuthFlows([string]$PoolId, [string]$ClientId)
{
    Write-Info "Enabling auth flows: $($RequiredFlows -join ', ')"

    # Read current client config so we don't overwrite unrelated settings.
    $currentJson = aws cognito-idp describe-user-pool-client `
        --user-pool-id $PoolId `
        --client-id    $ClientId `
        --region       $Region `
        --query        'UserPoolClient' `
        --output       json 2>&1

    if ($LASTEXITCODE -ne 0)
    {
        Write-Error "Could not describe app client $ClientId in pool $PoolId.`n$currentJson"
        exit 1
    }

    $client = $currentJson | ConvertFrom-Json

    # Guard: a client with a secret requires SECRET_HASH on every auth call.
    # The frontend cannot compute that hash, so we must warn and stop.
    $clientSecret = if ($client.PSObject.Properties['ClientSecret']) { $client.ClientSecret } else { $null }
    if (-not [string]::IsNullOrEmpty($clientSecret))
    {
        Write-Host ''
        Write-Host '  ERROR  The app client has a client secret.' -ForegroundColor Red
        Write-Host '         The frontend performs unauthenticated USER_PASSWORD_AUTH calls' -ForegroundColor Red
        Write-Host '         and cannot supply the required SECRET_HASH parameter.' -ForegroundColor Red
        Write-Host '         Create a new app client with GenerateSecret = false and update' -ForegroundColor Red
        Write-Host '         COGNITO_CLIENT_ID / VITE_COGNITO_CLIENT_ID with the new ID.' -ForegroundColor Red
        Write-Host '         You cannot remove a secret from an existing client.' -ForegroundColor Red
        exit 1
    }

    # Merge: keep whatever flows are already there and add the required ones.
    $existing = if ($client.ExplicitAuthFlows) { [string[]]$client.ExplicitAuthFlows } else { @() }
    $merged   = ($existing + $RequiredFlows) | Select-Object -Unique

    aws cognito-idp update-user-pool-client `
        --user-pool-id       $PoolId `
        --client-id          $ClientId `
        --region             $Region `
        --explicit-auth-flows $merged `
        --output             none 2>&1 | Out-Null

    if ($LASTEXITCODE -ne 0)
    {
        Write-Error "update-user-pool-client failed for client $ClientId."
        exit 1
    }

    Write-Ok "Auth flows updated: $($merged -join ', ')"
}

# ═════════════════════════════════════════════════════════════════════════════
# Main
# ═════════════════════════════════════════════════════════════════════════════

Write-Host ''
Write-Host '=== Cognito Setup ===' -ForegroundColor Cyan
Write-Host "    Region : $Region"
Write-Host "    Stack  : $StackName"

Confirm-AwsCli

# ── Option A: fix only the auth flows on an existing client ──────────────────
if ($FixClientOnly)
{
    Write-Step '[1/1] Fixing auth flows on existing client...'

    $PoolId   = Get-StackOutput 'UserPoolId'
    $ClientId = Get-StackOutput 'ClientId'

    Write-Info "Pool   : $PoolId"
    Write-Info "Client : $ClientId"

    Update-ClientAuthFlows -PoolId $PoolId -ClientId $ClientId

    Write-Host ''
    Write-Host '=== Done. Auth flows fixed. ===' -ForegroundColor Cyan
    Write-Host ''
    exit 0
}

# ── Option B: full deploy/update ─────────────────────────────────────────────

Write-Step '[1/3] Deploying CloudFormation stack...'
Write-Info "aws cloudformation deploy --template-file infra/cognito.yaml --stack-name $StackName --region $Region"

aws cloudformation deploy `
    --template-file   (Join-Path $RootDir 'infra' 'cognito.yaml') `
    --stack-name      $StackName `
    --region          $Region `
    --capabilities    CAPABILITY_IAM `
    --no-fail-on-empty-changeset 2>&1 | ForEach-Object { Write-Info $_ }

if ($LASTEXITCODE -ne 0)
{
    Write-Error 'CloudFormation deploy failed.  Check the AWS console for details.'
    exit 1
}
Write-Ok 'Stack deployed.'

Write-Step '[2/3] Reading stack outputs...'
$PoolId         = Get-StackOutput 'UserPoolId'
$ClientId       = Get-StackOutput 'ClientId'
$BackendPolicy  = Get-StackOutput 'BackendPolicyArn'

Write-Info "UserPoolId     : $PoolId"
Write-Info "ClientId       : $ClientId"
Write-Info "BackendPolicy  : $BackendPolicy"
Write-Ok 'Outputs read.'

Write-Step '[3/3] Ensuring auth flows are correct...'
Update-ClientAuthFlows -PoolId $PoolId -ClientId $ClientId

# ── Write values to .env files if they exist ─────────────────────────────────

Write-Host ''
Write-Host '  Updating .env files...' -ForegroundColor Yellow

if (Test-Path $BackendEnv)
{
    Set-EnvVar $BackendEnv 'AWS_REGION'              $Region
    Set-EnvVar $BackendEnv 'COGNITO_USER_POOL_ID'    $PoolId
    Set-EnvVar $BackendEnv 'COGNITO_CLIENT_ID'       $ClientId
    Write-Ok "backend/.env updated"
}
else
{
    Write-Host '  SKIP backend/.env not found (create it from backend/.env.example first)' -ForegroundColor DarkYellow
}

if (Test-Path $FrontendEnv)
{
    Set-EnvVar $FrontendEnv 'VITE_COGNITO_REGION'    $Region
    Set-EnvVar $FrontendEnv 'VITE_COGNITO_CLIENT_ID' $ClientId
    Write-Ok "frontend/.env updated"
}
else
{
    Write-Host '  SKIP frontend/.env not found (create it from frontend/.env.example first)' -ForegroundColor DarkYellow
}

Write-Host ''
Write-Host '=== Done. ===' -ForegroundColor Cyan
Write-Host ''
Write-Host 'Next steps:' -ForegroundColor White
Write-Host "  1. Attach BackendPolicyArn to the Elastic Beanstalk instance role:" -ForegroundColor DarkGray
Write-Host "       $BackendPolicy" -ForegroundColor DarkGray
Write-Host '  2. Apply database migrations:  npm run db:migrate' -ForegroundColor DarkGray
Write-Host '  3. Create the first admin:     npm run build --workspace backend' -ForegroundColor DarkGray
Write-Host '                                  npm run users --workspace backend -- admin you@university.edu "Your Name"' -ForegroundColor DarkGray
Write-Host '  4. Start the application:      npm run dev' -ForegroundColor DarkGray
Write-Host ''
