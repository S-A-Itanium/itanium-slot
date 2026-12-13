# React + Fastify + PostgreSQL — Task Board on AWS

A full-stack task board built with React, Fastify, Prisma ORM 7, and PostgreSQL.
Developed locally with Docker, deployed to AWS for the Código Facilito & AWS Hackathon.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7
- **Backend:** Node.js ≥ 20.19, TypeScript, Fastify 5
- **Database (local):** PostgreSQL 17 in Docker
- **Database (cloud):** Amazon RDS for PostgreSQL 17
- **Database access:** Prisma ORM 7 with the PostgreSQL `pg` driver adapter (`@prisma/adapter-pg`)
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
    ├──► AWS Amplify          (React SPA, HTTPS)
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

Create the backend environment file:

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

### 3. Generate Prisma Client and create the database tables

```powershell
npm run db:generate
npm run db:migrate --workspace backend -- --name init
```

If you later change `backend/prisma/schema.prisma`, create another migration with a descriptive name:

```powershell
npm run db:migrate --workspace backend -- --name add_due_date
```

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

- Frontend: `http://localhost:5173`
- Backend health check: `http://127.0.0.1:3000/health`
- Backend task API: `http://127.0.0.1:3000/api/tasks`

Press `Ctrl+C` to stop both servers.

---

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/` | API info and status |
| GET | `/health` | Health check |
| GET | `/api/tasks` | List tasks |
| POST | `/api/tasks` | Create a task |
| PATCH | `/api/tasks/:id` | Update a task |
| DELETE | `/api/tasks/:id` | Delete a task |

The backend applies CORS once, globally. It handles OPTIONS preflight requests automatically. There is no Vite proxy.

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
| `npm run db:migrate` | Run Prisma migrations |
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

**Key backend code changes required for production:**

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
