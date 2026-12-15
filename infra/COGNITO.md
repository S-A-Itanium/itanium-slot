# Cognito setup

Itanium Slot uses an **Amazon Cognito User Pool** for authentication.
The User Pool is created with the CloudFormation template `infra/cognito.yaml` and configured
automatically by `setup-cognito.ps1`.

---

## Quickstart

**Before running anything**, make sure your AWS credentials are valid:

```powershell
aws login
aws sts get-caller-identity   # should print your account ID without errors
```

Then run once from the repository root:

```powershell
.\setup-cognito.ps1
```

The script:

1. Deploys (or updates) the CloudFormation stack `itanium-slot-auth` in `us-east-2`.
2. Reads `UserPoolId`, `ClientId`, and `BackendPolicyArn` from the stack outputs.
3. Ensures the app client has the required auth flows enabled
   (`ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, `ALLOW_USER_SRP_AUTH`).
4. Writes `AWS_REGION`, `COGNITO_USER_POOL_ID`, and `COGNITO_CLIENT_ID` into `backend/.env`
   and `VITE_COGNITO_REGION` and `VITE_COGNITO_CLIENT_ID` into `frontend/.env`
   (only if those files already exist).

To use a different region:

```powershell
.\setup-cognito.ps1 -Region eu-west-1
```

> **If the deploy fails with "security token is invalid":** your session expired mid-deploy.
> Run `aws login` again. If the stack is now stuck in `ROLLBACK_COMPLETE`, delete it first:
> ```powershell
> aws cloudformation delete-stack --stack-name itanium-slot-auth --region us-east-2
> ```
> Wait ~15 seconds until `describe-stacks` says the stack does not exist, then re-run the script.

---

## Fixing a misconfigured client (without redeploying the stack)

If you get a **400 Bad Request** on the login page, the app client likely does not have
`USER_PASSWORD_AUTH` enabled. Fix it in one command:

```powershell
.\setup-cognito.ps1 -FixClientOnly
```

This reads the pool and client IDs from the existing stack and calls
`update-user-pool-client` to add the missing auth flows. Nothing else is changed.

### Manual equivalent (AWS CLI)

```powershell
aws cognito-idp update-user-pool-client `
  --user-pool-id  <UserPoolId> `
  --client-id     <ClientId> `
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH ALLOW_USER_SRP_AUTH `
  --region        us-east-2
```

### Manual equivalent (AWS Console)

1. **Cognito → User Pools → your pool → App integration → App clients** → click your client.
2. Under **Authentication flows** enable:
   - `ALLOW_USER_PASSWORD_AUTH`
   - `ALLOW_REFRESH_TOKEN_AUTH`
   - `ALLOW_USER_SRP_AUTH`
3. **Save changes**.

---

## Why USER_PASSWORD_AUTH returns 400

Cognito App Clients whitelist auth flows explicitly. `USER_PASSWORD_AUTH` is **off by default**
on clients created after mid-2023. The CloudFormation template in this repo always sets it, but
if the client was created manually or the stack was imported, the flow may be missing.

A second cause is a **client secret**. If the app client was created with *Generate client
secret* enabled, Cognito requires a `SECRET_HASH` parameter on every auth call. The frontend
makes unauthenticated calls directly to Cognito and cannot compute that hash. The script
detects this and prints an error. The only fix is to create a new client without a secret
(`GenerateSecret: false`) and update `COGNITO_CLIENT_ID` / `VITE_COGNITO_CLIENT_ID`.
You cannot remove a secret from an existing client.

---

## What the CloudFormation template creates

| Resource | Details |
| --- | --- |
| `UserPool` | Pool named `itanium-slot`. Username attribute is `email` (case-insensitive). Only admins can create users. Password: 8-char minimum, no complexity requirements. Temporary passwords valid 30 days. |
| `WebClient` | App client `itanium-slot-web`. No client secret. Auth flows: `ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`. Token revocation enabled. User-existence errors suppressed. |
| `BackendPolicy` | IAM Managed Policy with `AdminCreateUser`, `AdminGetUser`, `AdminSetUserPassword`, `AdminUpdateUserAttributes`, `AdminDeleteUser` on the User Pool. Attach this to the Elastic Beanstalk instance role. |

The User Pool has `DeletionPolicy: Retain`, so deleting the stack does **not** delete the pool or its accounts.

---

## Production setup

After running `.\setup-cognito.ps1`, do the following once:

**1. Attach `BackendPolicyArn`** to the Elastic Beanstalk instance role (the script prints the ARN).

**2. Set these environment variables in Elastic Beanstalk → Configuration → Environment properties:**

| Variable | Value |
| --- | --- |
| `AWS_REGION` | Region where the User Pool lives |
| `COGNITO_USER_POOL_ID` | Stack output `UserPoolId` |
| `COGNITO_CLIENT_ID` | Stack output `ClientId` |

**3. Set these in `frontend/.env.production`** (read at compile time by `deploy-amplify.ps1`):

| Variable | Value |
| --- | --- |
| `VITE_COGNITO_REGION` | Same region |
| `VITE_COGNITO_CLIENT_ID` | Stack output `ClientId` |

**4. Apply database migrations and create the first administrator.**

Point `backend/.env` at RDS (uncomment the RDS block, comment the local Docker block), then run:

```powershell
# First deploy, empty database:
.\setup-db.ps1 -Email tu@email.com -Name "Tu Nombre" -Reset

# Database already exists with data:
.\setup-db.ps1 -Email tu@email.com -Name "Tu Nombre"
```

The script applies the schema, registers migration baselines, loads all PostgreSQL functions, triggers and constraints, seeds the `permission_matrix`, and creates the first administrator. It prints a temporary password valid for 30 days; the app will ask the user to choose a permanent one on first login.

---

## Local development

The same User Pool is used in development. `setup-cognito.ps1` writes the values into
`backend/.env` and `frontend/.env` automatically. The backend also needs AWS credentials
to call the Cognito admin SDK (create/update/delete accounts); configure them with
`aws login` or by setting `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_REGION`
in `backend/.env`.

The backend never receives passwords. The frontend authenticates directly with Cognito and
passes only the resulting access token to the API.

---

## Troubleshooting: schema already exists in RDS but migration history is missing

If `prisma migrate dev` reports that migrations are applied in the database but missing from
the local `prisma/migrations/` directory, and offers to reset the schema, **do not reset** —
that drops all data.

This happens when the database was set up without committing the migration files, or when
the migration folder was deleted. The fix is to register the existing migrations as a baseline
without touching the data.

**Step 1 — Create the empty migration folders and files:**

```powershell
cd backend
New-Item -ItemType Directory -Force "prisma/migrations/20261212031429_init"
New-Item -ItemType Directory -Force "prisma/migrations/20261213000000_init"
New-Item -ItemType Directory -Force "prisma/migrations/20261213180000_internal_resource_room"
New-Item -ItemType Directory -Force "prisma/migrations/20261213220000_unlink_external_resources_from_rooms"
New-Item -ItemType Directory -Force "prisma/migrations/20261213230000_booking_id"
"" | Set-Content "prisma/migrations/20261212031429_init/migration.sql"
"" | Set-Content "prisma/migrations/20261213000000_init/migration.sql"
"" | Set-Content "prisma/migrations/20261213180000_internal_resource_room/migration.sql"
"" | Set-Content "prisma/migrations/20261213220000_unlink_external_resources_from_rooms/migration.sql"
"" | Set-Content "prisma/migrations/20261213230000_booking_id/migration.sql"
```

**Step 2 — Mark them as applied** (errors like "already recorded" are safe to ignore — it means
the migration was already tracked):

```powershell
npx prisma migrate resolve --applied 20261212031429_init
npx prisma migrate resolve --applied 20261213000000_init
npx prisma migrate resolve --applied 20261213180000_internal_resource_room
npx prisma migrate resolve --applied 20261213220000_unlink_external_resources_from_rooms
npx prisma migrate resolve --applied 20261213230000_booking_id
```

**Step 3 — Apply the remaining migrations** (these have SQL and must run normally):

```powershell
npx prisma migrate deploy
```

After these steps `setup-db.ps1` will run without errors.
