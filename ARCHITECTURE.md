# Arquitectura

Este documento describe cómo está construido **Itanium Slot**: la arquitectura de los entornos de **desarrollo** y **producción**, la infraestructura, las tecnologías, el modelo de datos y los flujos principales. Para instalar el proyecto consulta el [README](README.md) y para ver qué hace, [FEATURES.md](FEATURES.md).

## Contenido

1. [Visión general](#1-visión-general)
2. [Tecnologías](#2-tecnologías)
3. [Entorno de desarrollo](#3-entorno-de-desarrollo)
4. [Entorno de producción](#4-entorno-de-producción)
5. [Desarrollo frente a producción](#5-desarrollo-frente-a-producción)
6. [Backend](#6-backend)
7. [Autenticación y autorización](#7-autenticación-y-autorización)
8. [Modelo de datos](#8-modelo-de-datos)
9. [Flujo de reservas y solicitudes](#9-flujo-de-reservas-y-solicitudes)
10. [Tiempo real](#10-tiempo-real)
11. [Frontend](#11-frontend)
12. [Compilación y despliegue](#12-compilación-y-despliegue)
13. [Decisiones de diseño y límites conocidos](#13-decisiones-de-diseño-y-límites-conocidos)

---

## 1. Visión general

Itanium Slot es una aplicación de **tres capas** dentro de un monorepo de npm (`frontend` y `backend` son *workspaces*):

- **Frontend:** una SPA de React que se sirve como archivos estáticos.
- **Backend:** una API REST con Fastify, más un canal WebSocket para eventos en tiempo real.
- **Base de datos:** PostgreSQL, que además de guardar los datos **hace cumplir las reglas del negocio** (permisos, capacidad, estados) mediante funciones y *triggers*.

El inicio de sesión lo delega a **Amazon Cognito**: el navegador se autentica directamente con Cognito y la API solo valida el token que recibe.

```mermaid
flowchart LR
    spa["Frontend<br/>React + Vite"]
    api["Backend<br/>Fastify + Prisma"]
    db[("PostgreSQL")]
    cog["Amazon Cognito"]

    spa -->|"REST + WebSocket<br/>Bearer token"| api
    spa -->|"inicio de sesión"| cog
    api -->|"SQL (adaptador pg)"| db
    api -->|"valida tokens y<br/>administra cuentas"| cog
```

---

## 2. Tecnologías

| Capa | Tecnología | Para qué se usa |
| --- | --- | --- |
| Frontend | React 19, TypeScript 5, Vite 7 | Interfaz de usuario (SPA) |
| Backend | Node.js ≥ 20.19, TypeScript 5, Fastify 5 | API REST |
| Backend | `@fastify/websocket` 11 | Eventos en tiempo real |
| Backend | `@fastify/cors` 11 | Política CORS |
| Backend | `aws-jwt-verify` 5 | Validación de los tokens de acceso de Cognito |
| Backend | `@aws-sdk/client-cognito-identity-provider` 3 | Creación, actualización y borrado de cuentas en Cognito |
| Datos | PostgreSQL 17 | Base de datos relacional con funciones, *triggers* y restricciones de exclusión |
| Datos | Prisma ORM 7 + `@prisma/adapter-pg` + `pg` | Acceso a datos y migraciones |
| Herramientas | `tsx`, `concurrently`, `dotenv` | Ejecución en desarrollo y variables de entorno |
| Infraestructura | Docker Compose | PostgreSQL local |
| Infraestructura | AWS Cognito, Amplify, CloudFront, Elastic Beanstalk, RDS | Producción |
| Infraestructura | AWS CloudFormation (`infra/cognito.yaml`) | Creación del User Pool, su cliente y la política IAM del backend |
| Despliegue | PowerShell (`deploy-eb.ps1`) | Empaquetado del backend para Elastic Beanstalk |
| Despliegue | PowerShell (`deploy-amplify.ps1`) | Compilación del frontend y generación del ZIP para Amplify |
| Despliegue | PowerShell (`setup-cognito.ps1`) | Creación y verificación del User Pool de Cognito, corrección automática de los flujos de autenticación |

---

## 3. Entorno de desarrollo

Todo corre en la máquina del desarrollador, **excepto Cognito**, que siempre es un User Pool real de AWS (no hay emulador local).

```mermaid
flowchart LR
    dev(("Navegador"))

    subgraph pc["Máquina local"]
        vite["Vite (dev server)<br/>localhost:5173<br/>sirve la SPA"]
        api["Fastify con tsx watch<br/>puerto 3000"]
        studio["Prisma Studio<br/>(opcional)"]
        subgraph docker["Docker Desktop"]
            pg[("PostgreSQL 17<br/>127.0.0.1:5432<br/>volumen postgres_data")]
        end
    end

    cog["Amazon Cognito<br/>(User Pool real en AWS)"]

    dev -->|"1. carga la aplicación"| vite
    dev -->|"2. inicia sesión"| cog
    dev -->|"3. API y WebSocket<br/>http://127.0.0.1:3000"| api
    api -->|"SQL"| pg
    api -->|"claves públicas (JWKS)<br/>y SDK de administración<br/>con credenciales AWS locales"| cog
    studio --> pg
```

| Componente | Detalle |
| --- | --- |
| **Arranque** | `npm run dev` lanza con `concurrently` el backend (`tsx watch src/server.ts`, con recarga automática) y el frontend (`vite`). |
| **Frontend** | Vite sirve la SPA en `http://localhost:5173` (puerto fijo). **No hay proxy**: el navegador llama a la API directamente en `VITE_API_URL` (por defecto `http://127.0.0.1:3000`). |
| **Backend** | Fastify en el puerto `PORT` (3000). Escucha en todas las interfaces (`0.0.0.0`), igual que en producción. |
| **Base de datos** | Contenedor `postgres:17-alpine` definido en `compose.yaml`, con un volumen persistente y el puerto enlazado solo a `127.0.0.1`. |
| **Migraciones** | `prisma migrate deploy` aplica las migraciones SQL de `backend/prisma/migrations`. |
| **CORS** | La API acepta los orígenes `http://localhost:5173` y `http://127.0.0.1:5173`. |
| **Cognito** | El navegador usa `VITE_COGNITO_REGION` y `VITE_COGNITO_CLIENT_ID`. El backend usa `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` y `AWS_REGION`, y necesita credenciales de AWS locales para crear y modificar cuentas. |
| **Configuración** | `backend/.env` y `frontend/.env`, copiados desde los archivos `.env.example`. Ninguno se versiona. |

---

## 4. Entorno de producción

La producción se reparte en servicios administrados de AWS. **Se usa una única región para todos los servicios.**

```mermaid
flowchart LR
    user(("Usuario<br/>navegador"))

    subgraph aws["AWS"]
        amplify["AWS Amplify<br/>hospeda la SPA<br/>(ZIP subido a mano)"]
        cf["Amazon CloudFront<br/>HTTPS · sin caché<br/>reenvía todos los encabezados"]

        subgraph eb["Elastic Beanstalk · instancia única · Node.js en AL2023"]
            nginx["Nginx<br/>puerto 80"]
            node["Fastify<br/>node dist/server.js<br/>puerto 8080"]
            nginx -->|"proxy"| node
        end

        rds[("Amazon RDS<br/>PostgreSQL")]
        cog["Amazon Cognito<br/>User Pool"]
        iam["Rol IAM de la instancia<br/>+ BackendPolicy"]
    end

    user -->|"1. descarga la app<br/>HTTPS"| amplify
    user -->|"2. inicia sesión<br/>HTTPS"| cog
    user -->|"3. API REST y WebSocket<br/>HTTPS / WSS + Bearer token"| cf
    cf -->|"HTTP :80"| nginx
    node -->|"SQL · TLS · :5432"| rds
    node -->|"valida tokens (JWKS)"| cog
    node -->|"administra cuentas (SDK)"| cog
    iam -.->|"permisos de administración<br/>de cuentas"| node
```

| Componente | Función y configuración |
| --- | --- |
| **AWS Amplify** | Hospeda la SPA como archivos estáticos. **No está conectado a Git ni compila nada**: el frontend se compila en local con `deploy-amplify.ps1` (las variables `VITE_*` salen de `frontend/.env.production` y quedan incorporadas en el código) y el ZIP resultante se sube a mano como *My file contains built assets* en el entorno `preview`. `amplify.jsonc` solo se usaría si se conectara el repositorio. |
| **Amazon CloudFront** | Da **HTTPS** a la API (WAF desactivado). La instancia única de Elastic Beanstalk no termina TLS y un navegador no permite que una página HTTPS llame a una API HTTP (contenido mixto). Origen: dominio de Elastic Beanstalk por HTTP:80. Métodos `GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE`, política de caché **CachingDisabled** y política de origen **AllViewer**, para que lleguen al backend el encabezado `Authorization` (token), el `Origin` (CORS) y los encabezados de actualización a WebSocket. |
| **Elastic Beanstalk** | Entorno Node.js sobre Amazon Linux 2023 de **instancia única** (preset apto para Free Tier, en una `t3.micro`). El Nginx de la plataforma recibe en el puerto 80 y reenvía al puerto **8080**, donde escucha Fastify (`PORT=8080`; con otro puerto el health check falla y el entorno queda *Degraded*). El `Procfile` ejecuta `node dist/server.js` directamente, sin pasar por npm. `.ebextensions/nodecommand.config` amplía el tiempo máximo de los comandos de despliegue a 15 minutos. |
| **Amazon RDS** | PostgreSQL administrado. Se accede con TLS (`sslmode=no-verify`, ver [decisiones](#13-decisiones-de-diseño-y-límites-conocidos)). Las migraciones se aplican manualmente con `npm run db:migrate` antes de desplegar el backend. |
| **Amazon Cognito** | User Pool creado con CloudFormation mediante `setup-cognito.ps1`. Solo los administradores crean cuentas, el correo es el nombre de usuario, la contraseña exige al menos 8 caracteres y las contraseñas temporales valen 30 días. El cliente web no usa secreto y requiere los flujos `USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH` y `USER_SRP_AUTH`, que el script verifica y activa automáticamente (un cliente sin `USER_PASSWORD_AUTH` devuelve 400 en el inicio de sesión). La revocación de tokens está habilitada. El *User Pool* se **conserva** si se elimina la pila. Consulta [`infra/COGNITO.md`](infra/COGNITO.md) para la solución de problemas. |
| **IAM** | `infra/cognito.yaml` genera `BackendPolicy`, que se adjunta al rol de la instancia de Elastic Beanstalk y concede únicamente las acciones `AdminCreateUser`, `AdminGetUser`, `AdminSetUserPassword`, `AdminUpdateUserAttributes` y `AdminDeleteUser` sobre ese User Pool. No se guardan claves de AWS en el servidor. |
| **CORS** | La API acepta `FRONTEND_URL` y cualquier origen que termine en `.amplifyapp.com`, además de los orígenes locales. |

### Variables de entorno de producción

| Dónde | Variable | Valor |
| --- | --- | --- |
| Elastic Beanstalk | `DATABASE_URL` | Cadena de conexión a RDS con `?schema=public&sslmode=no-verify` |
| Elastic Beanstalk | `PORT` | `8080` |
| Elastic Beanstalk | `FRONTEND_URL` | URL de Amplify |
| Elastic Beanstalk | `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | Región y datos del User Pool |
| `frontend/.env.production` (se lee al compilar) | `VITE_API_URL` | URL de CloudFront |
| `frontend/.env.production` (se lee al compilar) | `VITE_COGNITO_REGION`, `VITE_COGNITO_CLIENT_ID` | Región y cliente de Cognito |

---

## 5. Desarrollo frente a producción

| Aspecto | Desarrollo | Producción |
| --- | --- | --- |
| Frontend | Vite dev server (`localhost:5173`) | Archivos estáticos en AWS Amplify (ZIP compilado en local y subido a mano) |
| Backend | `tsx watch` en la máquina local, puerto 3000 | `node dist/server.js` en Elastic Beanstalk, puerto 8080 detrás de Nginx |
| Entrada a la API | Directa, `http://127.0.0.1:3000` | A través de CloudFront (HTTPS) |
| Base de datos | PostgreSQL 17 en Docker | Amazon RDS for PostgreSQL |
| Conexión a la base | Sin TLS, usuario de ejemplo | TLS con `sslmode=no-verify`, credenciales reales |
| Autenticación | Cognito real | Cognito real |
| Credenciales de AWS del backend | Perfil o variables locales | Rol IAM de la instancia |
| Configuración | `backend/.env` y `frontend/.env` | Propiedades de entorno de EB (backend) y `frontend/.env.production` al compilar (frontend) |
| Origen CORS | `localhost:5173` y `127.0.0.1:5173` | `FRONTEND_URL` y `*.amplifyapp.com` |
| WebSocket | `ws://127.0.0.1:3000/ws` | `wss://<dominio de CloudFront>/ws` |
| Migraciones | `npm run db:migrate` contra Docker | `npm run db:migrate` contra RDS, antes de cada despliegue |
| Dependencias del backend | Todas (incluye las de desarrollo) | Solo las de producción, ya instaladas en el paquete |

---

## 6. Backend

### Estructura

```text
backend/
├── prisma/
│   ├── schema.prisma          modelos y enumerados de Prisma
│   └── migrations/            SQL: tablas, funciones, triggers
├── prisma7.config.ts          ruta del esquema, migraciones y DATABASE_URL
├── Procfile                   web: node dist/server.js
├── .ebextensions/             tiempo máximo de despliegue en Elastic Beanstalk
└── src/
    ├── server.ts              arranque, CORS, hooks, errores y registro de rutas
    ├── auth.ts                authenticate (token) y authorize (reglas por rol)
    ├── cognito.ts             cliente del SDK de Cognito
    ├── database.ts            PrismaClient con el adaptador pg
    ├── db-errors.ts           traduce errores de PostgreSQL, Prisma y Cognito a HTTP
    ├── realtime.ts            WebSocket y difusión de eventos
    ├── constants.ts, utils.ts enumerados y utilidades (fechas, BigInt)
    ├── routes/
    │   ├── users.ts           cuentas
    │   ├── resources.ts       aulas, equipamiento y recursos externos
    │   ├── allocations.ts     equipamiento interno por aula
    │   ├── scheduling.ts      bloques horarios y períodos programados
    │   ├── reservations.ts    solicitudes, reservas y bookings
    │   └── meta.ts            enumerados, permisos y conteos
    └── scripts/users.ts       primer administrador e importación de cuentas
```

### Ciclo de una petición

```mermaid
flowchart TD
    req["Petición HTTP"] --> cors["CORS"]
    cors --> authn["onRequest · authenticate<br/>valida el token de Cognito y<br/>busca la cuenta por cognito_sub"]
    authn --> val["Validación del esquema JSON<br/>(Fastify)"]
    val --> authz["preHandler · authorize<br/>reglas por rol y por dueño"]
    authz --> handler["Handler de la ruta<br/>(Prisma, consultas SQL,<br/>transacciones)"]
    handler --> db[("PostgreSQL<br/>triggers y restricciones")]
    handler --> ser["preSerialization<br/>BigInt a número"]
    ser --> resp["Respuesta JSON"]
    handler -. "error" .-> err["Manejador de errores<br/>HttpError, validación,<br/>errores de PostgreSQL y Cognito"]
    err --> resp
```

- **Rutas públicas:** `/`, `/health`, `/api/time` y `/ws`. Todas las demás exigen token.
- **Transacciones:** las operaciones que tocan varias filas (reservas, solicitudes, cuentas) se ejecutan en una transacción de Prisma; si algo falla, no queda nada a medias. La creación de una cuenta es parte de esa transacción: si falla Cognito, se deshace el alta en la base.
- **Errores:** los errores de PostgreSQL se traducen a `400` (datos inválidos), `403` (permiso), `404` o `409` (conflicto o recurso en uso), y los de Cognito a sus códigos equivalentes. Los mensajes de las reglas de negocio se escriben en los *triggers* y llegan a la interfaz.
- **Identificadores:** los `id` son `bigint`; se serializan como números cuando son seguros en JavaScript.

---

## 7. Autenticación y autorización

El navegador se autentica directamente con Cognito. El backend nunca ve la contraseña: solo recibe y valida el **token de acceso** y consulta el rol en su propia base de datos.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant SPA as Frontend
    participant C as Amazon Cognito
    participant API as Backend
    participant DB as PostgreSQL

    U->>SPA: correo y contraseña
    SPA->>C: InitiateAuth (USER_PASSWORD_AUTH)
    opt Contraseña temporal
        C-->>SPA: NEW_PASSWORD_REQUIRED
        SPA->>C: RespondToAuthChallenge (contraseña nueva)
    end
    C-->>SPA: token de acceso + token de actualización
    SPA->>API: GET /api/me · Authorization Bearer
    API->>C: verifica la firma con las claves públicas (JWKS)
    API->>DB: busca app_user por cognito_sub
    DB-->>API: id y rol
    API-->>SPA: perfil de la cuenta
    Note over SPA,C: Antes de que venza, el frontend renueva el token con REFRESH_TOKEN_AUTH. si falla, cierra la sesión
```

- **Identidad:** cada fila de `app_user` se enlaza con Cognito mediante `cognito_sub`. El correo también se guarda en la base.
- **Rol:** vive solo en la base de datos y se consulta en **cada petición**, así que un cambio de rol es inmediato y no depende de lo que diga el token.
- **Autorización centralizada:** `authorize` (en `auth.ts`) concentra todas las reglas de acceso. Lo que no esté listado explícitamente queda restringido por defecto: las lecturas se permiten a cualquier usuario autenticado, las escrituras sobre recursos, equipamiento y períodos a la Secretaría y al Administrator, y el resto solo al Administrator.
- **Permisos de reserva:** además del rol, el permiso de cada recurso (directo o solicitud) se evalúa en la base con `user_access`. Ver [FEATURES.md](FEATURES.md#1-roles-y-permisos).
- **Almacenamiento en el navegador:** los tokens se guardan en `localStorage`; ante un `401`, el frontend cierra la sesión.

---

## 8. Modelo de datos

El esquema se define con migraciones SQL (`backend/prisma/migrations`) y se refleja en `schema.prisma`. El SQL incluye elementos que Prisma no expresa, como funciones PL/pgSQL, *triggers* y una restricción de exclusión.

```mermaid
erDiagram
    app_user {
        bigint id PK
        text name
        text email "único sin distinguir mayúsculas"
        text cognito_sub UK
        text password_hash "heredado, ya no se usa"
        user_role role
    }
    resource {
        bigint id PK
        resource_type resource_type
        text name
    }
    room {
        bigint resource_id PK
        resource_permission permission
        boolean is_out_of_service
    }
    internal_resource {
        bigint resource_id PK
    }
    external_resource {
        bigint resource_id PK
        resource_permission permission
        int unit_count
        int out_of_service_count
    }
    internal_resource_room {
        bigint internal_resource_id PK
        bigint room_id PK
        int unit_count
        int out_of_service_count
    }
    permission_matrix {
        resource_permission permission PK
        user_role role PK
        access_level access
    }
    class_period {
        bigint id PK
        time start_time
        time end_time
    }
    scheduled_period {
        bigint id PK
        bigint class_period_id FK
        date period_date
    }
    reservation_request {
        bigint id PK
        bigint requester_id FK
        bigint answered_by_id FK
        text request_message
        text answer_message
        reservation_request_status status
        timestamptz created_at
        timestamptz answered_at
    }
    reservation {
        bigint id PK
        bigint resource_id FK
        bigint user_id FK
        bigint reservation_request_id FK
        uuid booking_id
        int quantity
        reservation_status status
        timestamptz created_at
    }
    reservation_scheduled_period {
        bigint reservation_id PK
        bigint scheduled_period_id PK
    }

    resource ||--o| room : "es un"
    resource ||--o| internal_resource : "es un"
    resource ||--o| external_resource : "es un"
    room ||--o{ internal_resource_room : "contiene"
    internal_resource ||--o{ internal_resource_room : "está en"
    class_period ||--o{ scheduled_period : "se programa en"
    app_user ||--o{ reservation_request : "solicita"
    app_user ||--o{ reservation_request : "responde"
    app_user ||--o{ reservation : "reserva"
    reservation_request ||--o{ reservation : "agrupa"
    resource ||--o{ reservation : "se reserva"
    reservation ||--o{ reservation_scheduled_period : "ocupa"
    scheduled_period ||--o{ reservation_scheduled_period : "es ocupado por"
```

### Cómo se modelan los recursos

`resource` es el supertipo y `room`, `internal_resource` y `external_resource` son sus subtipos. Una clave foránea compuesta `(id, resource_type)` garantiza que un recurso tenga **un único subtipo y que coincida con su tipo**. `permission_matrix` no se relaciona con tablas: combina el permiso del recurso con el rol de la persona para decidir si el acceso es directo (`DIRECT`) o por solicitud (`REQUEST`); una combinación ausente significa sin acceso.

### Reglas dentro de la base de datos

| Elemento | Qué garantiza |
| --- | --- |
| `user_access(usuario, recurso)` | Devuelve el acceso (`DIRECT`, `REQUEST` o nulo). El Administrator siempre tiene `DIRECT`. |
| `resource_capacity(recurso)` | Unidades reservables a la vez: 1 para un aula en servicio (0 si no lo está) y `unit_count − out_of_service_count` para un recurso externo. Es nulo para el equipamiento interno, que no se reserva solo. |
| `lock_resource(recurso)` | Bloquea la fila del recurso para serializar cambios concurrentes sobre él. |
| `check_availability(reserva)` | Si la reserva está aprobada, verifica que la suma de cantidades aprobadas de cada período no supere la capacidad. |
| `reservation_guard` | Al crear una reserva: verifica el acceso del usuario, la capacidad y la solicitud; **si pertenece a una solicitud queda `AwaitingAproval`**, y si no, solo puede crearse cuando el acceso es directo (queda `Aproved`). Al actualizar, una reserva dentro de una solicitud **siempre refleja el estado de su solicitud**. |
| `reservation_booking_uniform` | Al confirmar la transacción, comprueba que todas las reservas de un mismo `booking_id` pertenezcan a la misma solicitud, o a ninguna. |
| `reservation_request_guard` | Una solicitud nace `Open`, se responde una sola vez y solo un usuario con rol Secretary puede responderla. |
| `reservation_request_answered` | Al responder una solicitud, copia el estado a todas sus reservas. Si alguna ya no cabe, **se revierte toda la aprobación**. |
| `reservation_period_guard` y `reservation_period_availability` | Impiden cambiar los períodos de una solicitud ya respondida y revalidan la disponibilidad al agregar períodos. |
| Restricción de exclusión en `class_period` | Impide que dos bloques horarios se solapen (índice GiST sobre un rango de tiempo). |
| Índice único `lower(email)` | El correo no se repite sin importar mayúsculas. |

> **Ortografía de los estados.** Los valores almacenados son `Aproved` y `AwaitingAproval` (con una sola «p»), tal como están en la base y en la API. Se mantienen así por compatibilidad; no los «corrijas» sin migrar los datos.

### Historial de migraciones

| Migración | Cambio |
| --- | --- |
| `20261213000000_init` | Esquema inicial: tipos, tablas, matriz de permisos, funciones y *triggers*. |
| `20261213180000_internal_resource_room` | El equipamiento interno deja de pertenecer a una sola aula: puede estar en varias, con unidades y unidades fuera de servicio por aula. |
| `20261213220000_unlink_external_resources_from_rooms` | Los recursos externos dejan de asignarse a aulas; todas sus unidades vuelven al conjunto prestable. |
| `20261213230000_booking_id` | Agrega `booking_id` para agrupar los recursos reservados juntos. |
| `20261214193847_init` | Agrega `cognito_sub`, hace opcional `password_hash` y da al Administrator acceso directo a todo. |
| `20261214120000_request_keeps_all_pending` | Una solicitud mantiene **todas** sus reservas pendientes: se permiten recursos directos dentro de una solicitud, el estado de una reserva sigue al de su solicitud y un `booking_id` no puede repartirse entre «con solicitud» y «sin solicitud». Las filas existentes no se modifican. |

> **Baseline de migraciones:** las migraciones anteriores a `20261214193847_init` existen en `prisma/migrations/` con SQL vacío. El esquema ya estaba aplicado en RDS, por lo que se registraron con `prisma migrate resolve --applied <nombre>` en lugar de ejecutarlas. Si necesitás replicar el esquema desde cero, reconstruí el SQL a partir del `schema.prisma` actual con `prisma db push` o `prisma migrate diff`.

---

## 9. Flujo de reservas y solicitudes

### Crear una reserva

Una reserva (*booking*) agrupa varios recursos para los mismos períodos mediante un `booking_id` compartido. La API decide qué camino seguir según el permiso de **todos** los recursos:

```mermaid
sequenceDiagram
    actor U as Educator
    participant API as POST /api/bookings
    participant DB as PostgreSQL
    actor S as Secretary

    U->>API: recursos, cantidades y períodos
    API->>DB: user_access(usuario, recurso) para cada recurso

    alt Algún recurso requiere aprobación
        API->>DB: crea la solicitud (Open)
        API->>DB: inserta TODOS los recursos dentro de la solicitud
        DB-->>API: todos quedan AwaitingAproval
        API-->>U: 201 · status AwaitingAproval
        S->>API: PATCH /api/reservation-requests/:id/answer
        API->>DB: actualiza la solicitud
        DB->>DB: copia el estado a todas las reservas y revalida la disponibilidad
        DB-->>API: todas Aproved o todas Declined (o se revierte con 409)
    else Todos los recursos son directos
        API->>DB: inserta los recursos sin solicitud
        DB-->>API: todos quedan Aproved
        API-->>U: 201 · status Aproved
    end
```

### Estados

```mermaid
stateDiagram-v2
    direction LR
    state "Solicitud" as S {
        [*] --> Open
        Open --> Aproved: la Secretaría aprueba
        Open --> Declined: la Secretaría rechaza
        Open --> [*]: el solicitante la retira
    }
    state "Reservas de la solicitud" as R {
        [*] --> AwaitingAproval
        AwaitingAproval --> Aproved: la solicitud se aprueba
        AwaitingAproval --> Declined: la solicitud se rechaza
    }
```

- **Reservas directas** (sin solicitud) nacen `Aproved`.
- **Reservas dentro de una solicitud** nacen `AwaitingAproval` y cambian **todas juntas**, en la misma transacción que la respuesta. Ninguna puede aprobarse o rechazarse por separado mientras la solicitud siga abierta.
- **Capacidad:** solo las reservas `Aproved` ocupan capacidad. Dos solicitudes pendientes pueden pedir lo mismo; el conflicto se detecta y se bloquea al aprobar la segunda.

---

## 10. Tiempo real

```mermaid
flowchart LR
    a["Cliente A<br/>crea una reserva"] -->|"REST"| api["Fastify"]
    api -->|"transacción"| db[("PostgreSQL")]
    api -->|"broadcastRealtime"| ws["Conjunto de clientes<br/>WebSocket /ws"]
    ws -->|"reservations:changed<br/>requests:changed"| b["Cliente B"]
    ws -->|"reservations:changed<br/>requests:changed"| c["Cliente C"]
    b -->|"vuelve a pedir los datos"| api
```

- Cada operación que modifica datos emite un evento (`users:changed`, `resources:changed`, `scheduling:changed`, `reservations:changed` o `requests:changed`) con el tipo de cambio y los identificadores involucrados, **sin incluir datos de negocio**. Al recibirlo, las pantallas vuelven a consultar la API.
- Cada 15 segundos el servidor emite `server:time` con su hora; el cliente además responde `ping` con `pong`. Con eso el frontend mantiene un **reloj sincronizado con el servidor** para decidir qué períodos pasaron o están en curso.
- El cliente se reconecta automáticamente si la conexión se corta. La URL se deriva de `VITE_API_URL` (`http` pasa a `ws` y `https` a `wss`).
- En producción, la ruta CloudFront → Nginx → Fastify debe permitir la actualización de HTTP a WebSocket; la política **AllViewer** de CloudFront reenvía los encabezados necesarios.

---

## 11. Frontend

```mermaid
flowchart TD
    app["App"] --> rt["RealtimeProvider<br/>WebSocket y reloj del servidor"]
    rt --> auth["AuthProvider<br/>sesión, perfil y matriz de permisos"]
    auth --> router{"¿Hay sesión?"}
    router -->|"no"| login["LoginPage"]
    router -->|"sí"| shell["AppShell<br/>menú según el rol"]
    shell --> p1["ReservationsPage<br/>+ CreateReservationWizard"]
    shell --> p2["ResourcesPage"]
    shell --> p3["RequestsPage"]
    shell --> p4["AccountsPage"]
    shell --> p5["SchedulingPage"]

    p1 & p2 & p3 & p4 & p5 --> api["apiClient<br/>fetch con token Bearer"]
    login --> cog["cognito.ts<br/>fetch directo a Cognito"]
    api --> cog
```

- **Sin enrutador ni gestor de estado externo:** `App` mantiene la sección activa y cada página carga y administra sus propios datos con el cliente de la API, apoyándose en los eventos en tiempo real para refrescarse.
- **`services/cognito.ts`** habla directamente con la API pública de Cognito (inicio de sesión, cambio de contraseña inicial, renovación y revocación de tokens) sin librerías adicionales. Las renovaciones simultáneas comparten una sola solicitud.
- **`services/apiClient.ts`** agrega el token a cada petición, convierte los errores del servidor en mensajes legibles y expone un método por endpoint.
- **`types/domain.ts`** reúne los tipos del dominio y las etiquetas que se muestran en pantalla.
- **Componentes compartidos:** grilla semanal de períodos (`PeriodMatrixGrid`), grilla de reservas (`ReservationGrid`), diálogos modales y de confirmación e iconos.
- Las variables `VITE_*` se resuelven en la compilación; por eso cambiar la URL de la API requiere recompilar (compilar de nuevo con `deploy-amplify.ps1` y subir el ZIP).

---

## 12. Compilación y despliegue

### Backend → Elastic Beanstalk

`deploy-eb.ps1` arma un paquete listo para ejecutar:

```mermaid
flowchart LR
    a["npm run build<br/>prisma generate + tsc"] --> b["Copia dist, prisma y<br/>.ebextensions al paquete<br/>+ package.json, .npmrc, Procfile"]
    b --> c["npm install --omit=dev<br/>dentro de .eb-bundle"]
    c --> d["backend-deploy.zip<br/>7-Zip si está instalado"]
    d --> e["Upload and deploy<br/>en la consola de EB"]
    e --> f["Procfile<br/>node dist/server.js"]
```

El cliente de Prisma se genera en `src/generated/prisma` (no se versiona) y se compila junto con el resto en `dist/`.

### Frontend → Amplify

Amplify no compila: recibe archivos ya compilados.

```mermaid
flowchart LR
    a["frontend/.env.production<br/>VITE_API_URL y VITE_COGNITO_*"] --> b["deploy-amplify.ps1<br/>valida las variables y ejecuta<br/>npm run build --workspace frontend"]
    b --> c["frontend/dist<br/>(tsc + vite build)"]
    c --> d["frontend-deploy.zip<br/>index.html en la raíz"]
    d --> e["Amplify · Create deployment<br/>My file contains built assets<br/>entorno preview"]
```

No se debe usar *Redeploy* sobre un despliegue anterior, porque vuelve a publicar el ZIP viejo sin recompilar.

### Orden de despliegue

```mermaid
flowchart LR
    cog["0. Cognito<br/>setup-cognito.ps1"] --> m["1. Migraciones<br/>npm run db:migrate<br/>contra RDS"] --> be["2. Backend<br/>deploy-eb.ps1 y subir ZIP"] --> fe["3. Frontend<br/>deploy-amplify.ps1 y subir ZIP"]
```

El paso 0 solo es necesario la primera vez (o para corregir el cliente de Cognito). Los pasos 1-3 se omiten si no aplican: si solo cambia el backend sin tocar el esquema, basta el paso 2; si solo cambia el frontend, el paso 3.

### Base de datos

Las migraciones se aplican a mano con `npm run db:migrate` apuntando a la base correspondiente. En producción se ejecutan **antes** de subir una nueva versión del backend.

Para configurar una base de datos nueva desde cero (primer despliegue o máquina nueva), `setup-db.ps1` automatiza los pasos: aplica el schema, registra las migraciones existentes, carga las funciones y triggers de PostgreSQL, llena la `permission_matrix` y crea el primer usuario administrador en Cognito y en la base. Usar `-Reset` para borrar y recrear desde cero cuando no hay datos que conservar.

---

## 13. Decisiones de diseño y límites conocidos

**Decisiones**

- **Las reglas del negocio viven en PostgreSQL.** Permisos, capacidad, estados y exclusividad de horarios se verifican con funciones, *triggers* y restricciones, de modo que se cumplen aunque se llame a la API de forma manual y bajo concurrencia.
- **Cognito en lugar de contraseñas propias.** Las contraseñas no pasan por el backend ni se guardan en la base (`password_hash` quedó como columna heredada, opcional).
- **CloudFront delante de Elastic Beanstalk** para obtener HTTPS sin balanceador de carga ni certificado en la instancia, manteniendo el costo bajo.
- **`node_modules` dentro del paquete de despliegue.** Prisma descarga componentes nativos al instalar; en una instancia pequeña eso podía superar el tiempo máximo de Elastic Beanstalk. Con las dependencias ya instaladas, la instancia solo arranca la aplicación.
- **`sslmode=no-verify` en RDS.** Con `sslmode=require` el adaptador `pg` de Prisma no validaba la cadena de certificados de RDS y fallaba con `P1011`. La conexión va cifrada, pero no se verifica la autoridad certificadora.
- **`PORT=8080` y `Procfile`.** El Nginx de Elastic Beanstalk reenvía el puerto 80 al 8080, y en Amazon Linux 2023 el comando de inicio se declara en un `Procfile` porque el espacio de nombres `NodeCommand` de `.ebextensions` ya no existe.
- **Política `AllViewer` en CloudFront.** Hace que el encabezado `Origin` llegue a Fastify; sin él la validación de CORS falla.
- **Un `booking_id` por reserva.** Permite mostrar, mover y eliminar como una unidad los recursos reservados juntos.

**Límites conocidos**

- **El tiempo real vive en la memoria del proceso.** Con una única instancia de Elastic Beanstalk funciona; si se escalara a varias, cada una solo notificaría a sus propios clientes y haría falta un medio compartido (por ejemplo, un *pub/sub*).
- **El canal `/ws` no exige token.** Solo emite avisos de cambio con identificadores, sin datos de negocio, y los datos siempre se piden a la API autenticada.
- **Los tokens se guardan en `localStorage`**, lo habitual en una SPA pero expuesto ante un eventual ataque XSS.
- **El despliegue es manual.** Ni el backend ni el frontend tienen una canalización de CI/CD: se generan los ZIP en una máquina local y se suben a la consola de AWS.
- **No hay emulador local de Cognito:** desarrollar requiere conexión a Internet y un User Pool de AWS.
- **Las reservas aprobadas antes de la migración `20261214120000_request_keeps_all_pending` no se modifican.** Si existen reservas antiguas que mezclan estados dentro de un mismo `booking_id`, se conservan tal como estaban; las nuevas ya no pueden mezclarlos.
