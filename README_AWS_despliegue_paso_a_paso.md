# Guía de despliegue en AWS — paso a paso

Todo lo que hicimos para dejar la app corriendo en producción, sin errores, en orden.

---

## Arquitectura final

```
[ Navegador ]
    │
    ├──► AWS Amplify          (frontend React, HTTPS)
    │
    └──► Amazon CloudFront    (terminación HTTPS, caché desactivada)
              │ HTTP :80
              ▼
         Elastic Beanstalk    (Nginx → Fastify :8080)
              │ SSL :5432
              ▼
         Amazon RDS           (PostgreSQL 17)
```

CloudFront resuelve el problema de Mixed Content: Amplify sirve el frontend por HTTPS pero EB no tiene certificado SSL propio. CloudFront hace de intermediario HTTPS gratuito.

---

## 1. Base de datos — Amazon RDS

1. Crear una instancia PostgreSQL 17 en RDS (us-east-2), base de datos `appdb`.
2. Habilitar acceso público temporalmente para poder correr las migraciones desde local.
3. Desde la carpeta `backend`, apuntar el `.env` a RDS y correr las migraciones:

```powershell
cd backend
npx prisma migrate deploy
```

4. Una vez migrado, restringir el acceso público al security group de EB.

> En la `DATABASE_URL` usar `sslmode=no-verify` (no `sslmode=require`). Prisma 7 con `@prisma/adapter-pg` no usa el bundle de certificados del sistema para RDS, lo que causa el error `P1011` con `sslmode=require`. La conexión sigue siendo cifrada, solo se omite la verificación de la cadena de certificados.

---

## 2. Backend — AWS Elastic Beanstalk

### Preparar el código

- En `server.ts`, el servidor escucha en `host: '0.0.0.0'` (no `127.0.0.1`) para que Nginx pueda alcanzar Fastify dentro de la instancia.
- CORS configurado para aceptar `process.env.FRONTEND_URL` y cualquier subdominio `*.amplifyapp.com`.

### Crear el entorno en EB

1. Crear una aplicación Node.js en Elastic Beanstalk con el preset **instancia única (Free Tier eligible)**.
2. Plataforma: **Node.js on Amazon Linux 2023**.

### Configurar propiedades de entorno

En EB → Configuración → Propiedades de entorno:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | `postgresql://user:pass@host:5432/appdb?schema=public&sslmode=no-verify` |
| `PORT` | `8080` |
| `FRONTEND_URL` | URL de Amplify |

`PORT` debe ser `8080`. EB tiene un proxy Nginx que redirige el puerto 80 externo al 8080 interno. Con `PORT=3000` el health check falla y el entorno queda en Degraded.

### Generar y subir el bundle

```powershell
.\deploy-eb.ps1
```

Luego subir `backend-deploy.zip` en EB → **Cargar e implementar**.

**Por qué el bundle incluye `node_modules`:** Prisma descarga un binario nativo durante `npm install`. En una instancia `t3.micro` esto supera el timeout de deploy de EB (`TimedOut: 1`). El bundle lleva las dependencias de producción preinstaladas para que EB nunca corra `npm install`.

**Por qué existe el `Procfile`:** El namespace `NodeCommand` de `.ebextensions` no existe en AL2023. En esa plataforma el comando de inicio se define con un `Procfile`:

```
web: node dist/server.js
```

---

## 3. HTTPS — Amazon CloudFront

1. Crear una distribución con el dominio de EB como origen.
2. Configuración del origen:

| Ajuste | Valor |
|---|---|
| Origin domain | dominio de EB |
| Protocolo | HTTP only (puerto 80) |
| Métodos HTTP | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE |
| Cache policy | CachingDisabled |
| Origin request policy | AllViewer |
| WAF | Desactivado |

- **CachingDisabled** para que las respuestas de la API no queden cacheadas.
- **AllViewer** para que el header `Origin` llegue a Fastify y la validación de CORS funcione.

La URL resultante (`https://xxxxxx.cloudfront.net`) es la que usa el frontend como `VITE_API_URL`.

---

## 4. Frontend — AWS Amplify

Amplify en este proyecto **no está conectado a Git**. Cada vez que cambia el frontend hay que buildear y subir el ZIP manualmente.

### Configurar la variable de entorno

En `frontend/.env.production`:

```
VITE_API_URL=https://xxxxxx.cloudfront.net
```

### Buildear y deployar

```powershell
.\deploy-amplify.ps1
```

Luego en Amplify → Deployments → **Create deployment**:

1. Seleccionar **My file contains built assets**
2. Subir `frontend-deploy.zip`
3. Elegir el environment `preview`

> No usar **Redeploy** sobre un deployment existente — eso re-sube el ZIP viejo sin rebuildar.

---

## 5. Actualizar cuando hay cambios

### Solo cambia el backend

```powershell
# Si hubo cambios en el schema de Prisma, migrar primero:
cd backend
npx prisma migrate deploy
cd ..

# Luego buildear y subir:
.\deploy-eb.ps1
# Subir backend-deploy.zip en EB → Cargar e implementar
```

### Solo cambia el frontend

```powershell
.\deploy-amplify.ps1
# Subir frontend-deploy.zip en Amplify → Deployments → Create deployment
```

### Cambian los dos

Migrar primero, después deployar backend, después deployar frontend.

---

## Scripts de deploy

| Script | Qué hace |
|---|---|
| `.\deploy-eb.ps1` | Compila TypeScript, instala deps de producción, genera `backend-deploy.zip` |
| `.\deploy-amplify.ps1` | Compila el frontend, genera `frontend-deploy.zip` |
