# React + Fastify + PostgreSQL — University Resources API & Endpoint Tester

A full-stack university resource management API and interactive endpoint tester built with React, Fastify, Prisma ORM 7, and PostgreSQL.
Developed locally with Docker, deployed to AWS for the Código Facilito & AWS Hackathon.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7 (interactive API endpoint tester)
- **Backend:** Node.js ≥ 20.19, TypeScript, Fastify 5
- **Database (local):** PostgreSQL 17 in Docker
- **Database (cloud):** Amazon RDS for PostgreSQL 17
- **Database access:** Prisma ORM 7 with the PostgreSQL `pg` driver adapter (`@prisma/adapter-pg`), backed by the SQL schema, constraints, PL/pgSQL functions, and triggers in [`backend/prisma/migrations/20261213000000_init/migration.sql`](backend/prisma/migrations/20261213000000_init/migration.sql)
- **Local API address:** `http://127.0.0.1:3000`
- **Local frontend address:** `http://localhost:5173`

## Live deployment

| Service | URL |
| --- | --- |
| Frontend (AWS Amplify) | https://preview-f5w7--itanium-slot.amplify.app |
| API endpoint (CloudFront) | https://ddnz5w5x31qki.cloudfront.net |
| Backend origin (Elastic Beanstalk) | http://itanium-slot-api-v4-env.eba-rdripggp.us-east-2.elasticbeanstalk.com |

## Architecture

```
[ Browser ]
    │
    ├──► AWS Amplify          (React Endpoint Tester SPA, HTTPS)
    │
    └──► Amazon CloudFront    (HTTPS termination, cache disabled)
              │ HTTP :80
              ▼
         Elastic Beanstalk    (Nginx → Fastify :8080)
              │ SSL :5432
              ▼
         Amazon RDS           (PostgreSQL 17)
```

CloudFront sits in front of Elastic Beanstalk so the browser can call the API over HTTPS without mixed-content errors. The Free Tier EB environment does not terminate SSL on its own.

---

## Requirements

- Node.js **20.19 or newer** (Node 22 or 24 LTS is suitable)
- npm (included with Node.js)
- Docker Desktop running on Windows
- Git

---

## Local development

### 1. Configure the local database

Open PowerShell in the project directory.

Create the environment files:

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

The example credentials are for local development only. They are not production credentials.

Start PostgreSQL:

```powershell
npm run db:up
```

Check that it is running:

```powershell
docker compose ps
```

### 2. Install dependencies

From the project root:

```powershell
npm install
```

### 3. Generate Prisma Client and apply the database migration

```powershell
npm run db:generate
npm run db:migrate
```

`npm run db:migrate` runs `prisma migrate deploy`, which applies the initial migration containing the university resources tables, enums, `permission_matrix` seed rows, GiST exclusion constraints, helper functions, and triggers.

Open Prisma Studio to inspect your records:

```powershell
npm run db:studio
```

### 4. Start the application

From the project root:

```powershell
npm run dev
```

This starts both services:

- Frontend (Endpoint Tester): `http://localhost:5173`
- Backend health check: `http://127.0.0.1:3000/health`
- Backend metadata & counts: `http://127.0.0.1:3000/api/meta`

Press `Ctrl+C` to stop both servers.

---

## Database schema (`university_resources`)

The PostgreSQL schema in `backend/prisma/schema.prisma` and `backend/prisma/migrations/20261213000000_init/migration.sql` models university rooms, internal equipment, loanable external resources, class periods, scheduled periods, reservation requests, and reservations:

- **Users & access:** `app_user` (`Administrator`, `Secretary`, `Educator`, `Student`) and seeded `permission_matrix` rules evaluated via `user_access(user_id, resource_id)`.
- **Resources & allocations:** `resource` supertype with `room`, `internal_resource`, and `external_resource` subtypes, `external_resource_room` allocations, `resource_capacity(resource_id)`, and `trg_check_allocation` consistency triggers.
- **Scheduling:** `class_period` with a GiST exclusion constraint preventing overlapping time windows, plus `scheduled_period` calendar dates.
- **Reservations & approvals:** `reservation_request`, `reservation`, and `reservation_scheduled_period`, guarded by `trg_request_guard`, `trg_request_answered`, `trg_reservation_guard`, `trg_reservation_availability`, `trg_period_guard`, and `trg_period_availability`.

PostgreSQL constraint and trigger errors (`check_violation`, `insufficient_privilege`, `unique_violation`, `exclusion_violation`, `foreign_key_violation`) raised through Prisma's `pg` adapter are mapped to `400`, `403`, or `409` JSON responses so rule rejections can be inspected directly in the endpoint tester.

---

## API endpoints

### System & Metadata

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/` | API info and status |
| GET | `/health` | Health check and database connectivity check |
| GET | `/api/meta` | Database enum values, `permission_matrix`, and table row counts |
| GET | `/api/permission-matrix` | List all permission matrix rules |

### Users

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/users` | List users (optional `?role=`) |
| GET | `/api/users/:id` | Get a user by ID |
| POST | `/api/users` | Create a user (hashes password with `scrypt`) |
| PATCH | `/api/users/:id` | Update user fields |
| DELETE | `/api/users/:id` | Delete a user |

### Resources & Room Allocations

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/resources` | List all resources with subtype fields and `capacity` (optional `?type=`) |
| GET | `/api/resources/:id` | Get a resource with subtype details and links |
| GET | `/api/resources/:id/access` | Evaluate `user_access` and `resource_capacity` (`?userId=`) |
| POST | `/api/resources/rooms` | Create a `Room` |
| PATCH | `/api/resources/rooms/:id` | Update a `Room` |
| POST | `/api/resources/internal` | Create an `InternalResource` inside a room |
| PATCH | `/api/resources/internal/:id` | Update an `InternalResource` |
| POST | `/api/resources/external` | Create an `ExternalResource` |
| PATCH | `/api/resources/external/:id` | Update an `ExternalResource` |
| DELETE | `/api/resources/:id` | Delete a resource |
| GET | `/api/allocations` | List `external_resource_room` allocations |
| PUT | `/api/allocations/:externalResourceId/rooms/:roomId` | Upsert an external resource room allocation |
| DELETE | `/api/allocations/:externalResourceId/rooms/:roomId` | Remove an external resource room allocation |

### Scheduling

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/class-periods` | List class periods |
| POST | `/api/class-periods` | Create a class period (rejects overlaps via GiST exclusion) |
| DELETE | `/api/class-periods/:id` | Delete a class period |
| GET | `/api/scheduled-periods` | List scheduled periods (optional `?date=`, `?classPeriodId=`) |
| POST | `/api/scheduled-periods` | Create a scheduled period on a specific date |
| DELETE | `/api/scheduled-periods/:id` | Delete a scheduled period |

### Reservation Requests & Reservations

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/reservation-requests` | List reservation requests (optional `?status=`, `?requesterId=`) |
| GET | `/api/reservation-requests/:id` | Get a reservation request with nested reservations |
| POST | `/api/reservation-requests` | Create an `Open` request (with optional initial items) |
| PATCH | `/api/reservation-requests/:id/answer` | Approve or decline an `Open` request (Secretary only) |
| DELETE | `/api/reservation-requests/:id` | Delete a reservation request |
| GET | `/api/reservations` | List reservations with scheduled periods (optional filters) |
| GET | `/api/reservations/:id` | Get a reservation with its scheduled periods |
| POST | `/api/reservations` | Create a direct or request-linked reservation |
| PUT | `/api/reservations/:id/periods` | Replace scheduled periods on a reservation |
| PATCH | `/api/reservations/:id/status` | Update a reservation status |
| DELETE | `/api/reservations/:id` | Delete a reservation |

The backend applies CORS once, globally (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`). It handles OPTIONS preflight requests automatically. There is no Vite proxy.

---

## Frontend endpoint tester

The React frontend in `frontend/` is a Postman-style endpoint tester preloaded with every API route above:

- **Configurable target URL:** Switch between local (`http://127.0.0.1:3000`) and deployed CloudFront/EB URLs from the top bar, with one-click `/health` latency checks.
- **Grouped & searchable catalog:** Browse all routes by domain, inspect database trigger notes, and load default JSON payloads automatically.
- **Parameter & body editor:** Dedicated inputs for path parameters, query parameters, custom headers, and a JSON editor with live syntax validation, formatting, and `Ctrl+Enter` send support.
- **Response inspector, history & DB snapshot:** Inspect status codes, latency, payload size, formatted/raw JSON, and response headers, replay requests from History, or load a live snapshot of current IDs.

---

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start frontend and backend |
| `npm run build` | Build both workspaces |
| `npm run db:up` | Start PostgreSQL |
| `npm run db:down` | Stop containers; keep database volume |
| `npm run db:logs` | Follow PostgreSQL logs |
| `npm run db:generate` | Regenerate Prisma Client |
| `npm run db:migrate` | Apply Prisma migrations (`prisma migrate deploy`) |
| `npm run db:studio` | Open Prisma Studio |
| `.\deploy-eb.ps1` | Build and package for Elastic Beanstalk |

**Data warning:** `npm run db:down` preserves your data. `docker compose down -v` deletes the PostgreSQL volume and all data in it.

---

## Environment variables

### Backend

| Variable | Local | Production (EB) |
| --- | --- | --- |
| `DATABASE_URL` | Docker connection string | RDS connection string with `sslmode=no-verify` |
| `PORT` | `3000` | `8080` |
| `FRONTEND_URL` | `http://localhost:5173` | Amplify URL |

**Local:** copy `backend/.env.example` → `backend/.env`.  
**Production:** set directly in EB → Configuration → Environment properties. Never commit real credentials.

> `sslmode=no-verify` is required in production instead of `sslmode=require`. Prisma's `@prisma/adapter-pg` does not use the system certificate bundle for RDS, causing a TLS error (`P1011`) with `sslmode=require`. The connection is still encrypted; only certificate chain verification is skipped.

### Frontend

| Variable | Local | Production (Amplify) |
| --- | --- | --- |
| `VITE_API_URL` | `http://127.0.0.1:3000` | CloudFront HTTPS URL |

**Local:** copy `frontend/.env.example` → `frontend/.env`.  
**Production:** set `VITE_API_URL` in Amplify → App settings → Environment variables. Amplify injects it at build time so `frontend/.env.production` does not need to change between deploys.

> Anything prefixed with `VITE_` is bundled into browser code. Never put secrets there.

---

## AWS deployment

### Step 1 — Amazon RDS (PostgreSQL)

Provision a PostgreSQL 17 instance in us-east-2. Enable public access only during the initial migration, then restrict it to the EB security group.

Run the initial migration from your local machine, pointing `DATABASE_URL` at RDS:

```powershell
npx prisma migrate deploy --schema backend/prisma/schema.prisma
```

For subsequent schema changes, run `migrate deploy` before uploading a new backend bundle.

### Step 2 — Elastic Beanstalk (backend)

Create a Node.js on AL2023 environment with the **single instance (Free Tier eligible)** preset.

The backend bundle is built by the deploy script:

```powershell
.\deploy-eb.ps1
```

This compiles TypeScript, runs `prisma generate`, installs only production dependencies, and produces `backend-deploy.zip`. Upload it via **Upload and deploy** in the EB console.

The bundle includes:

- `dist/` — compiled JavaScript
- `prisma/` — schema and SQL migrations
- `node_modules/` — production dependencies only (no devDeps, no Prisma binary download on the instance)
- `Procfile` — tells EB to run `node dist/server.js` directly, bypassing npm on the instance
- `.ebextensions/nodecommand.config` — sets the deploy timeout to 15 minutes

> **Why `node_modules` is included in the bundle:** Prisma downloads a native query engine binary during `npm install`. On a Free Tier `t3.micro` instance this takes long enough to exceed EB's default command timeout, causing the deployment to abort with `TimedOut: 1`. Bundling pre-installed production dependencies means EB never runs `npm install` on the instance at all — it just starts the app.

**Environment properties to set in EB → Configuration → Environment properties:**

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `postgresql://user:pass@host:5432/appdb?schema=public&sslmode=no-verify` |
| `PORT` | `8080` |
| `FRONTEND_URL` | `https://your-branch--your-app.amplify.app` |

`PORT` must be `8080`. EB's built-in Nginx proxy forwards external port 80 to internal port 8080. Using port 3000 causes the health check to fail and the environment stays in Degraded.

**Key backend code settings for production:**

- `host: '0.0.0.0'` in `app.listen()` — required so Nginx can reach Fastify inside the instance.
- CORS configured to accept `process.env.FRONTEND_URL` and any `*.amplifyapp.com` subdomain in addition to localhost origins.

### Step 3 — Amazon CloudFront (HTTPS layer)

Create a distribution with the EB domain as the custom origin:

| Setting | Value |
| --- | --- |
| Origin domain | `your-env.eba-xxxxxxxx.us-east-2.elasticbeanstalk.com` |
| Protocol | HTTP only (port 80) |
| Allowed HTTP methods | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE |
| Cache policy | CachingDisabled |
| Origin request policy | AllViewer |
| WAF | Off (Free Tier) |

**CachingDisabled** prevents stale API responses. **AllViewer** forwards the `Origin` header to Fastify so CORS validation works correctly.

The resulting CloudFront URL (`https://xxxxxx.cloudfront.net`) is what the frontend uses as `VITE_API_URL`.

### Step 4 — AWS Amplify (frontend)

Connect the repo to Amplify. The build configuration in `amplify.jsonc` is already set:

```json
{
  "deploy": {
    "install": "npm ci",
    "build": "npm run build --workspace frontend",
    "output_directory": "frontend/dist"
  }
}
```

Set `VITE_API_URL` in Amplify → App settings → Environment variables pointing to your CloudFront URL. Amplify injects it at build time — no code change needed when the URL changes.

---

## Team

Built for the Código Facilito & AWS Hackathon by Sabrina Maristán & Alejo Bottesch [S&A Itanium].

AWS database configuration assisted by the AWS Support Assistant. Deployment configuration, troubleshooting, and documentation completed with the help of [Kiro](https://kiro.dev), an AI development assistant.
