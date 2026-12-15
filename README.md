# Itanium Slot

Sistema web para **gestionar y reservar los recursos de una universidad**: aulas, equipamiento interno de las aulas y recursos externos prestables (proyectores, notebooks, etc.). Cada rol tiene permisos distintos: algunos recursos se reservan al instante y otros requieren que una Secretaría apruebe una solicitud.

> **Origen del proyecto.** La idea del proyecto, la base de datos, el código del backend y el del frontend fueron **reescritos a partir de nuestro proyecto de grado anterior**. En esta versión se eliminaron funcionalidades, se reemplazaron tecnologías y los esquemas de datos y la infraestructura sufrieron una reestructuración profunda.

## Documentación

| Documento | Contenido |
| --- | --- |
| [FEATURES.md](FEATURES.md) | Lista completa de funcionalidades: cuentas, recursos, períodos de clase, reservas, solicitudes, tiempo real y permisos por rol. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Arquitectura de los entornos de desarrollo y producción, infraestructura, tecnologías, modelo de datos y flujos, con diagramas. |
| [infra/COGNITO.md](infra/COGNITO.md) | Pasos originales para crear el sistema de inicio de sesión (AWS Cognito). |

## Tecnologías

| Capa | Tecnología |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 7 |
| Backend | Node.js (≥ 20.19), TypeScript, Fastify 5, WebSocket |
| Base de datos | PostgreSQL 17 (Docker en desarrollo, Amazon RDS en producción) |
| Acceso a datos | Prisma ORM 7 con el adaptador `pg` (`@prisma/adapter-pg`) |
| Autenticación | Amazon Cognito (User Pool) |
| Producción | AWS Amplify, Amazon CloudFront, AWS Elastic Beanstalk, Amazon RDS, Cognito |

## Estructura del repositorio

```text
.
├── backend/                 API Fastify + Prisma
│   ├── prisma/              schema.prisma y migraciones SQL
│   ├── src/                 servidor, rutas, autorización, tiempo real, scripts
│   ├── Procfile             comando de arranque en Elastic Beanstalk
│   └── .ebextensions/       configuración de despliegue de Elastic Beanstalk
├── frontend/                SPA React (Vite)
├── infra/
│   ├── cognito.yaml         plantilla de CloudFormation (User Pool + política IAM)
│   └── COGNITO.md           guía de Cognito (setup, solución de problemas)
├── compose.yaml             PostgreSQL local con Docker
├── amplify.jsonc            configuración de compilación de Amplify (solo aplica si se conecta Git)
├── setup-cognito.ps1        crea/actualiza el User Pool y corrige los flujos de autenticación
├── deploy-eb.ps1            empaqueta el backend para Elastic Beanstalk
├── deploy-amplify.ps1       compila el frontend y genera el ZIP para Amplify
└── package.json             monorepo con npm workspaces (frontend + backend)
```

---

## Primeros pasos

### Requisitos comunes

- **Node.js 20.19 o superior** (sirven Node 22 y 24 LTS) y npm.
- **Git**.
- **Una cuenta de AWS y AWS CLI configurado.** El inicio de sesión usa Amazon Cognito tanto en desarrollo como en producción; no existe un emulador local. Crear el User Pool en una cuenta de AWS de pruebas es suficiente para desarrollar.

Los comandos de ejemplo están escritos para **PowerShell** (Windows). En macOS o Linux reemplaza `Copy-Item` por `cp` y `$env:VARIABLE="..."` por `export VARIABLE="..."`.

### Entorno de desarrollo

Requiere además **Docker Desktop** en ejecución (para PostgreSQL).

**1. Instalar dependencias** (desde la raíz del proyecto):

```powershell
npm install
```

**2. Crear los archivos de entorno:**

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Hay cuatro archivos de ejemplo en el repositorio:

| Archivo | Para qué | Cómo usar |
| --- | --- | --- |
| `backend/.env.example` | Desarrollo local (Docker) | Copiar a `backend/.env` |
| `backend/.env.production.example` | Referencia de las variables de EB | No se copia — es solo documentación. Las variables van en EB → Configuration → Environment properties |
| `frontend/.env.example` | Desarrollo local | Copiar a `frontend/.env` |
| `frontend/.env.production.example` | Build de producción para Amplify | Copiar a `frontend/.env.production`, completar los valores reales y ejecutar `.\deploy-amplify.ps1` |

Cuando necesites apuntar `backend/.env` a RDS (por ejemplo para correr `setup-db.ps1`), descomenta el bloque RDS y comenta el bloque Docker. Volvé al bloque Docker cuando termines.

**3. Crear el User Pool de Cognito** y escribir los IDs en los archivos de entorno:

```powershell
.\setup-cognito.ps1
```

El script despliega la plantilla CloudFormation `infra/cognito.yaml`, se asegura de que el cliente tenga los flujos de autenticación correctos habilitados, y escribe `AWS_REGION`, `COGNITO_USER_POOL_ID` y `COGNITO_CLIENT_ID` en `backend/.env` y `VITE_COGNITO_REGION` y `VITE_COGNITO_CLIENT_ID` en `frontend/.env` automáticamente. Para usar una región distinta a `us-east-2`, pasa `-Region <región>`. Consulta [`infra/COGNITO.md`](infra/COGNITO.md) para más detalles y para solucionar problemas de configuración.

**4. Levantar PostgreSQL:**

```powershell
npm run db:up
docker compose ps
```

**5. Generar el cliente de Prisma y aplicar las migraciones:**

```powershell
npm run db:generate
npm run db:migrate
```

`db:migrate` ejecuta `prisma migrate deploy`: aplica todas las migraciones existentes (tablas, tipos, funciones, triggers y la matriz de permisos inicial).

**6. Crear el primer administrador.** El sistema nace sin usuarios y las cuentas se crean desde la propia aplicación, por lo que el primer administrador se crea con un script. Necesita credenciales de AWS con permisos de administración sobre el User Pool (por ejemplo, tu perfil de AWS CLI):

```powershell
npm run build --workspace backend
npm run users --workspace backend -- admin tu.correo@universidad.edu "Tu Nombre"
```

El script imprime una **contraseña temporal** (válida 30 días); al iniciar sesión por primera vez la aplicación te pedirá elegir una propia.

**7. Iniciar la aplicación:**

```powershell
npm run dev
```

| Servicio | Dirección |
| --- | --- |
| Frontend | <http://localhost:5173> |
| API | <http://127.0.0.1:3000> |
| Estado de la API | <http://127.0.0.1:3000/health> |

`Ctrl+C` detiene ambos servidores. Desde la aplicación, el administrador puede crear el resto de las cuentas, los recursos y los períodos de clase (consulta [FEATURES.md](FEATURES.md)).

> **Datos:** `npm run db:down` conserva los datos de la base. `docker compose down -v` **borra el volumen** de PostgreSQL y todo su contenido; no lo ejecutes salvo que quieras empezar de cero.

### Entorno de producción

La producción se compone de **Amplify** (frontend), **CloudFront** (HTTPS hacia la API), **Elastic Beanstalk** (backend), **RDS** (PostgreSQL) y **Cognito** (cuentas). El diagrama completo y el porqué de cada decisión están en [ARCHITECTURE.md](ARCHITECTURE.md). Usa **la misma región de AWS** para todos los servicios.

**1. Cognito.** Crea el User Pool con el script y anota `BackendPolicyArn`:

```powershell
.\setup-cognito.ps1 -Region <región>
```

El script despliega la plantilla CloudFormation, verifica los flujos de autenticación del cliente y escribe los IDs en los archivos `.env` si existen. Consulta [`infra/COGNITO.md`](infra/COGNITO.md) para la configuración de producción y para solucionar el error 400 en el inicio de sesión.

**2. Base de datos (RDS).** Crea una instancia de Amazon RDS for PostgreSQL 17 (la misma versión que en desarrollo) con una base de datos llamada `appdb`; el despliegue de referencia usa la región `us-east-2`. Habilita el acceso público **solo de forma temporal** para poder aplicar las migraciones desde tu máquina:

```powershell
$env:DATABASE_URL = "postgresql://USUARIO:CLAVE@HOST:5432/appdb?schema=public&sslmode=no-verify"
npm run db:migrate
```

> Se usa `sslmode=no-verify` en lugar de `sslmode=require` porque el adaptador `pg` de Prisma no usa el almacén de certificados del sistema para validar la cadena de RDS y falla con el error `P1011`. La conexión sigue cifrada; solo se omite la verificación de la cadena de certificados.

Cuando termines, **restringe el acceso público** de RDS al grupo de seguridad de Elastic Beanstalk. Cada vez que cambie el esquema, ejecuta `npm run db:migrate` **antes** de subir una nueva versión del backend.

**3. Backend (Elastic Beanstalk).** Crea una aplicación y un entorno **Node.js sobre Amazon Linux 2023** con el preset de **instancia única (apto para Free Tier)** y adjunta `BackendPolicyArn` al rol de la instancia (permite al backend administrar las cuentas de Cognito). Genera el paquete y súbelo desde la consola con *Upload and deploy*:

```powershell
.\deploy-eb.ps1
```

El script compila el backend, instala solo las dependencias de producción dentro del paquete y genera `backend-deploy.zip`. Configura estas **propiedades de entorno** en *Configuration → Environment properties* (nunca las guardes en el repositorio; `backend/.env.production.example` es solo documentación):

| Variable | Valor |
| --- | --- |
| `DATABASE_URL` | `postgresql://USUARIO:CLAVE@HOST:5432/appdb?schema=public&sslmode=no-verify` |
| `PORT` | `8080`. El Nginx de Elastic Beanstalk reenvía el puerto 80 al 8080; con otro valor (por ejemplo 3000) el health check falla y el entorno queda en *Degraded* |
| `FRONTEND_URL` | URL del frontend en Amplify, por ejemplo `https://rama--app.amplifyapp.com` |
| `AWS_REGION` | Región de Cognito |
| `COGNITO_USER_POOL_ID` | Salida `UserPoolId` |
| `COGNITO_CLIENT_ID` | Salida `ClientId` |

Dos detalles del paquete que conviene conocer:

- **Incluye `node_modules`.** Prisma descarga un binario nativo durante `npm install`; en una instancia `t3.micro` eso supera el tiempo máximo de despliegue de Elastic Beanstalk (`TimedOut: 1`). El paquete ya lleva las dependencias de producción instaladas, así que la instancia nunca ejecuta `npm install`.
- **Usa un `Procfile`** (`web: node dist/server.js`). En Amazon Linux 2023 el espacio de nombres `NodeCommand` de `.ebextensions` no existe, y el comando de inicio se define con el `Procfile`.

**4. CloudFront.** Crea una distribución cuyo origen sea el dominio de Elastic Beanstalk usando **solo HTTP (puerto 80)**:

| Ajuste | Valor |
| --- | --- |
| Protocolo del origen | Solo HTTP (puerto 80) |
| Métodos HTTP permitidos | `GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE` |
| Política de caché | `CachingDisabled` |
| Política de solicitud al origen | `AllViewer` |
| WAF | Desactivado |

CloudFront resuelve el problema de *Mixed Content*: Amplify sirve el frontend por HTTPS, pero Elastic Beanstalk no tiene certificado propio. `CachingDisabled` evita respuestas obsoletas de la API y `AllViewer` hace que el encabezado `Origin` llegue a Fastify (necesario para CORS) junto con `Authorization` (el token de Cognito). La URL resultante `https://xxxx.cloudfront.net` es la dirección pública de la API y el valor de `VITE_API_URL`.

**5. Frontend (Amplify).** Amplify **no está conectado a Git**: cada vez que cambia el frontend se compila en tu máquina y se sube el resultado como un ZIP. Crea `frontend/.env.production` (ignorado por Git) a partir de `frontend/.env.production.example`:

```powershell
Copy-Item frontend/.env.production.example frontend/.env.production
```

| Variable | Valor |
| --- | --- |
| `VITE_API_URL` | URL de CloudFront |
| `VITE_COGNITO_REGION` | Región de Cognito |
| `VITE_COGNITO_CLIENT_ID` | Salida `ClientId` |

> Todo lo que empieza con `VITE_` queda incluido en el código que descarga el navegador. **Nunca** pongas secretos ahí.

Compila y genera el ZIP (el script comprueba que las variables estén completas):

```powershell
.\deploy-amplify.ps1
```

Después, en la consola de Amplify, ve a *Deployments → Create deployment*, elige **My file contains built assets**, sube `frontend-deploy.zip` y selecciona el entorno `preview`.

> No uses **Redeploy** sobre un despliegue existente: vuelve a publicar el ZIP viejo sin recompilar.

**6. Primer administrador.** Apunta `backend/.env` a RDS (descomenta el bloque RDS, comenta el bloque Docker local), asegúrate de que las credenciales de AWS estén activas (`aws login`) y ejecuta:

```powershell
# Primera vez, base de datos vacía:
.\setup-db.ps1 -Email tu.correo@universidad.edu -Name "Tu Nombre" -Reset

# Base de datos ya existente con datos:
.\setup-db.ps1 -Email tu.correo@universidad.edu -Name "Tu Nombre"
```

El script aplica el schema, registra las migraciones, carga las funciones y triggers de PostgreSQL, llena la `permission_matrix` y crea el primer administrador en Cognito y en la base. Imprime una **contraseña temporal** válida 30 días; al iniciar sesión por primera vez la aplicación pedirá elegir una propia. Si existen cuentas anteriores a Cognito, vincúlalas con `npm run users --workspace backend -- import`. Cuando termines, vuelve a dejar el bloque Docker local activo en `backend/.env`.

### Actualizar producción

| Qué cambió | Qué hacer |
| --- | --- |
| Solo el backend | Si cambió el esquema de Prisma, `npm run db:migrate` contra RDS primero. Luego `.\deploy-eb.ps1` y subir `backend-deploy.zip` en Elastic Beanstalk (*Upload and deploy*). |
| Solo el frontend | `.\deploy-amplify.ps1` y subir `frontend-deploy.zip` en Amplify (*Create deployment*). |
| Ambos | Migrar, luego desplegar el backend y por último el frontend. |
| El historial de migraciones no está sincronizado con RDS | Correr `.\setup-db.ps1` en lugar de `npm run db:migrate`. El script registra las migraciones existentes y aplica las pendientes. Ver `infra/COGNITO.md` para el procedimiento detallado. |

---

## Comandos útiles

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia backend y frontend en modo desarrollo |
| `npm run build` | Compila backend y frontend |
| `npm run db:up` | Inicia PostgreSQL en Docker |
| `npm run db:down` | Detiene los contenedores y conserva los datos |
| `npm run db:logs` | Sigue los registros de PostgreSQL |
| `npm run db:generate` | Regenera el cliente de Prisma |
| `npm run db:migrate` | Aplica las migraciones (`prisma migrate deploy`) |
| `npm run db:studio` | Abre Prisma Studio para inspeccionar los datos |
| `npm run users --workspace backend -- admin <correo> "<nombre>"` | Crea el primer administrador (requiere `npm run build --workspace backend`) |
| `npm run users --workspace backend -- import` | Vincula con Cognito las cuentas que no tienen acceso aún |
| `.\deploy-eb.ps1` | Genera `backend-deploy.zip` para Elastic Beanstalk |
| `.\deploy-amplify.ps1` | Compila el frontend y genera `frontend-deploy.zip` para Amplify |
| `.\setup-cognito.ps1` | Despliega el User Pool de Cognito, verifica los flujos de autenticación y actualiza los archivos `.env` |
| `.\setup-cognito.ps1 -FixClientOnly` | Solo corrige los flujos de autenticación del cliente existente (soluciona el error 400 en el login) |
| `.\setup-db.ps1 -Email <correo> -Name "<nombre>"` | Aplica schema, funciones, triggers, `permission_matrix` y crea el primer administrador. Agregar `-Reset` para borrar y recrear la base desde cero |

## Solución de problemas

### Error 400 al iniciar sesión (Bad Request a Cognito)

El cliente de la aplicación de Cognito no tiene el flujo `USER_PASSWORD_AUTH` habilitado.
Corrígelo en un solo comando:

```powershell
.\setup-cognito.ps1 -FixClientOnly
```

Consulta [`infra/COGNITO.md`](infra/COGNITO.md) para la explicación completa y las alternativas manuales.

### El cliente de Cognito tiene un secreto de cliente

Si el cliente fue creado manualmente con *Generate client secret* activado, el frontend no puede
autenticarse (no puede calcular el `SECRET_HASH` requerido). El script detecta esta situación e
imprime un error. La única solución es crear un cliente nuevo sin secreto y actualizar las
variables `COGNITO_CLIENT_ID` / `VITE_COGNITO_CLIENT_ID` con el nuevo ID.

---

## Seguridad

- Toda la API, salvo `/`, `/health`, `/api/time` y `/ws`, exige un token de acceso de Cognito válido; los permisos de cada rol se validan en el backend, no en el frontend.
- Nunca subas `.env` ni `.env.production` al repositorio (ya están ignorados); solo se versionan los archivos `*.example`.
- El puerto de PostgreSQL local está enlazado a `127.0.0.1`, por lo que no queda expuesto en tu red.
- En producción, limita el acceso público a RDS: ábrelo únicamente mientras aplicas las migraciones desde tu máquina y restríngelo después al grupo de seguridad de Elastic Beanstalk.
