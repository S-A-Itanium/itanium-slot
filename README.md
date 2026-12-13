# React + Fastify + PostgreSQL starter

A clean local full-stack starter intended to be developed locally first and deployed to AWS later.

## Stack

- **Frontend:** React, TypeScript, Vite
- **Backend:** Node.js, TypeScript, Fastify
- **Database:** PostgreSQL 17 in Docker
- **Database access:** Prisma ORM 7 with the PostgreSQL `pg` driver adapter
- **Local API address:** `http://127.0.0.1:3000`
- **Local frontend address:** `http://localhost:5173`

This ZIP contains the complete local development project. It does **not** create AWS resources or deploy anything. No AWS charges are incurred by running this project locally.

## Requirements

- Node.js **20.19 or newer** (Node 22 or 24 LTS is suitable)
- npm (included with Node.js)
- Docker Desktop running on Windows
- Git (optional, but recommended)

## 1. Configure the local database

Open PowerShell in the extracted project directory.

Create the backend environment file:

```powershell
Copy-Item backend/.env.example backend/.env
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

## 2. Install dependencies

From the project root:

```powershell
npm install
```

## 3. Generate Prisma Client and create the database tables

Generate the Prisma client:

```powershell
npm run db:generate
```

Create the initial migration and tables:

```powershell
npm run db:migrate --workspace backend -- --name init
```

If you later change `backend/prisma/schema.prisma`, create another migration with a descriptive name, for example:

```powershell
npm run db:migrate --workspace backend -- --name add_due_date
```

Open Prisma Studio to inspect your records:

```powershell
npm run db:studio
```

## 4. Start the application

From the project root:

```powershell
npm run dev
```

This starts both services:

- Frontend: `http://localhost:5173`
- Backend health check: `http://127.0.0.1:3000/health`
- Backend task API: `http://127.0.0.1:3000/api/tasks`

Press `Ctrl+C` to stop both development servers.

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| GET | `/api/tasks` | List tasks |
| POST | `/api/tasks` | Create a task |
| PATCH | `/api/tasks/:id` | Update a task |
| DELETE | `/api/tasks/:id` | Delete a task |

The backend applies CORS once, globally, for the two local Vite origins (`localhost:5173` and `127.0.0.1:5173`). It handles OPTIONS preflight requests automatically. There is no Vite proxy.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start frontend and backend |
| `npm run db:up` | Start PostgreSQL |
| `npm run db:down` | Stop containers; keep database volume |
| `npm run db:logs` | Follow PostgreSQL logs |
| `npm run db:generate` | Regenerate Prisma Client |
| `npm run db:migrate` | Run Prisma migrations (normally pass a migration name) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run build` | Build backend and frontend |

**Data warning:** `npm run db:down` preserves your database data. `docker compose down -v` deletes the PostgreSQL volume and all data stored in it. Do not run the latter unless you intentionally want to erase the local database.

## Configuration

`backend/.env.example` contains the local PostgreSQL connection string. Copy it to `backend/.env` before running Prisma or the backend.

The frontend API address is configured in `frontend/.env.example`. The application defaults to `http://127.0.0.1:3000` if that file is absent. To use the example file:

```powershell
Copy-Item frontend/.env.example frontend/.env
```

Vite must be restarted after changing frontend environment variables.

## Security and AWS

- The local PostgreSQL port is bound to `127.0.0.1`, not exposed to your LAN.
- The Fastify server listens on `127.0.0.1` for local development.
- The CORS allowlist is deliberately limited to the local frontend origins.
- Do not put database credentials or AWS secrets in frontend environment variables. Anything prefixed with `VITE_` is bundled into browser code.
- Do not expose this unauthenticated example API publicly.
- AWS deployment (private RDS networking, backend deployment, frontend hosting, authentication, and production CORS settings) is a separate step and is intentionally not included in this local starter.
