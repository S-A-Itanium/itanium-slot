# Funcionalidades

Este documento enumera todo lo que hace **Itanium Slot**, organizado por área. Para saber cómo está construido consulta [ARCHITECTURE.md](ARCHITECTURE.md) y para instalarlo, el [README](README.md).

## Contenido

1. [Roles y permisos](#1-roles-y-permisos)
2. [Cuentas e inicio de sesión](#2-cuentas-e-inicio-de-sesión)
3. [Recursos](#3-recursos)
4. [Períodos de clase](#4-períodos-de-clase)
5. [Reservas](#5-reservas)
6. [Solicitudes de reserva](#6-solicitudes-de-reserva)
7. [Tiempo real](#7-tiempo-real)
8. [Reglas de integridad](#8-reglas-de-integridad)
9. [Navegación e interfaz](#9-navegación-e-interfaz)
10. [Referencia de la API](#10-referencia-de-la-api)

---

## 1. Roles y permisos

Existen cuatro roles:

| Rol | Resumen |
| --- | --- |
| **Administrator** | Control total. Siempre reserva de forma directa cualquier recurso reservable. |
| **Secretary** | Gestiona recursos, períodos de clase y las cuentas de educadores y estudiantes. Es el único rol que puede aprobar o rechazar solicitudes. |
| **Educator** | Reserva recursos según el permiso de cada uno (directo o mediante solicitud). |
| **Student** | Igual que Educator, pero con menos recursos accesibles. |

### Permiso de cada recurso

Cada aula y cada recurso externo tiene asignado **un permiso** que decide qué puede hacer cada rol con él. La relación vive en la tabla `permission_matrix` y se consulta desde la pestaña *Permissions* de la pantalla de recursos.

| Permiso | Secretary | Educator | Student |
| --- | :---: | :---: | :---: |
| `DirectAll` — Direct for Everyone | Directo | Directo | Directo |
| `StaffDirect_StudentReq` — Staff Direct · Student Request | Directo | Directo | Solicitud |
| `StaffDirectOnly` — Staff Only (Direct) | Directo | Directo | Sin acceso |
| `SecDirect_AllReq` — Secretary Direct · Everyone Request | Directo | Solicitud | Solicitud |
| `SecDirect_EduReq` — Secretary Direct · Educator Request | Directo | Solicitud | Sin acceso |
| `SecDirectOnly` — Secretary Only (Direct) | Directo | Sin acceso | Sin acceso |

- **Directo:** la reserva queda aprobada en el acto.
- **Solicitud:** la reserva queda pendiente hasta que una Secretaría la apruebe.
- **Sin acceso:** el recurso no se puede reservar ni solicitar.
- **Administrator** siempre tiene acceso directo, independientemente del permiso del recurso.

### Qué puede hacer cada rol

| Acción | Administrator | Secretary | Educator | Student |
| --- | :---: | :---: | :---: | :---: |
| Ver recursos, períodos y reservas | ✔ | ✔ | ✔ | ✔ |
| Crear reservas propias | ✔ | ✔ | ✔ | ✔ |
| Crear reservas en nombre de otro usuario | ✔ | — | — | — |
| Editar o eliminar reservas propias | ✔ | ✔ | ✔ | ✔ |
| Editar o eliminar reservas de otros | ✔ | — | — | — |
| Ver todas las reservas en una pestaña propia (*All Reservations*) | ✔ | ✔ | — | — |
| Ver solicitudes de otros | ✔ | ✔ | — | — |
| **Aprobar o rechazar solicitudes** | — | ✔ | — | — |
| Retirar (eliminar) solicitudes propias que siguen abiertas | ✔ | ✔ | ✔ | ✔ |
| Eliminar solicitudes de otros | ✔ | — | — | — |
| Crear, editar y eliminar recursos y asignaciones de equipamiento | ✔ | ✔ | — | — |
| Crear y eliminar períodos de clase | ✔ | ✔ | — | — |
| Ver las cuentas | ✔ | Solo educadores y estudiantes | — | — |
| Crear, editar y eliminar cuentas | Todos los roles | Solo educadores y estudiantes | — | — |

Todos los permisos se validan en el backend; ocultar un botón en la interfaz nunca es la única protección.

---

## 2. Cuentas e inicio de sesión

### Inicio de sesión

- Ingreso con **correo y contraseña** a través de Amazon Cognito; el navegador habla directamente con Cognito y la API solo recibe el token de acceso.
- **Cambio de contraseña obligatorio en el primer ingreso:** las cuentas se crean con una contraseña temporal (válida 30 días) y la aplicación pide elegir una propia al entrar por primera vez.
- **Sesión persistente:** el token se renueva automáticamente con el token de actualización mientras la sesión sea válida; si expira o es revocado, la aplicación vuelve a la pantalla de ingreso.
- **Cierre de sesión** que revoca el token de actualización en Cognito.
- Solo pueden ingresar personas cuya cuenta haya sido creada por un administrador o una secretaría (no existe el autorregistro).
- El **rol se lee de la base de datos en cada petición**, por lo que un cambio de rol se aplica de inmediato.

### Gestión de cuentas (pantalla *Accounts*)

Disponible para Administrator y Secretary.

- Listado agrupado por rol, con contadores y filtro por rol.
- Búsqueda por nombre o correo.
- **Crear cuenta:** nombre, correo, rol y contraseña temporal (mínimo 8 caracteres). Se crea a la vez en la base de datos y en Cognito.
- **Editar cuenta:** cambiar nombre, correo (también se actualiza en Cognito), rol y, opcionalmente, restablecer la contraseña. La contraseña que otra persona asigna es temporal; la que cada usuario cambia para sí mismo es definitiva.
- **Eliminar cuenta:** borra la cuenta de la base de datos y de Cognito. No se puede eliminar la propia cuenta ni una cuenta que todavía tenga reservas o solicitudes.
- El correo es único sin distinguir mayúsculas de minúsculas.
- Una Secretary solo ve y administra cuentas de **Educator** y **Student**; únicamente un Administrator puede crear o modificar cuentas de Administrator y Secretary.

### Herramientas de línea de comandos

- `users admin <correo> "<nombre>"`: crea el **primer administrador** de un sistema vacío (y su cuenta en Cognito).
- `users import`: crea las cuentas de Cognito para los usuarios que todavía no están vinculados.

---

## 3. Recursos

Pantalla *Resources*. Todos los usuarios pueden consultarla; Administrator y Secretary pueden gestionar. Tiene una pestaña por tipo de recurso más la pestaña *Permissions*, y cada recurso tiene una vista de detalle.

### Tipos de recurso

| Tipo | Qué es | Cómo se reserva |
| --- | --- | --- |
| **Room** (aula) | Espacio físico con un permiso asignado. | Se reserva completa (capacidad 1). |
| **Internal Resource** (equipamiento interno) | Equipamiento que forma parte de las aulas (por ejemplo, computadoras o pizarras). No tiene permiso propio. | No se reserva por separado: acompaña al aula en la que está. |
| **External Resource** (recurso externo) | Recurso prestable con unidades (proyectores, notebooks, etc.) y un permiso asignado. | Se reserva por **cantidad de unidades**. |

### Funcionalidades

- Crear, editar y eliminar aulas, equipamiento interno y recursos externos.
- **Aulas:** nombre, permiso y marca de **fuera de servicio** (una aula fuera de servicio no se puede reservar).
- **Recursos externos:** nombre, permiso, **cantidad total de unidades** y **unidades fuera de servicio**. La capacidad prestable es la diferencia entre ambas.
- **Equipamiento interno por aula:** un mismo equipamiento puede estar en varias aulas, indicando para cada una cuántas unidades hay y cuántas están fuera de servicio. Se gestiona desde el detalle del aula o del equipamiento.
- Vista de detalle de cada aula con su equipamiento y de cada equipamiento con las aulas donde está.
- Indicación de **capacidad actual** y estado (fuera de servicio) de cada recurso.
- Búsqueda de recursos.
- Consulta de la **matriz de permisos** y de qué acceso (directo, solicitud o ninguno) tiene cada rol con cada permiso.
- Confirmación antes de eliminar. Un recurso con reservas no se puede eliminar.

---

## 4. Períodos de clase

Pantalla *Class Periods* (Administrator y Secretary).

- Definen los **bloques horarios diarios** (por ejemplo, 08:00–09:00) que se pueden reservar.
- Crear y eliminar bloques. **Los bloques no pueden solaparse** entre sí y el fin debe ser posterior al inicio.
- Botón **Seed 08:00–17:00** (solo para Administrator, cuando no hay bloques) que carga una grilla estándar de bloques.
- Los **períodos programados** (un bloque en una fecha concreta) se crean automáticamente al reservar; no hace falta cargarlos de antemano.
- No se puede eliminar un bloque que ya tiene fechas programadas.

---

## 5. Reservas

Pantalla *Reservations* y asistente de nueva reserva.

### Crear una reserva (asistente)

1. **Elegir períodos** en una grilla semanal (lunes a viernes, con opción de incluir fin de semana), navegable por semanas. Se pueden elegir varios períodos de distintos días. Los períodos pasados quedan bloqueados.
2. **Elegir recursos.** La lista indica el estado de cada recurso para los períodos elegidos:
   - **Book directly:** se confirma en el acto.
   - **Needs approval:** requiere solicitud a la Secretaría.
   - **Reserved:** ya está ocupado en alguno de los períodos.
   - **No permission:** el rol no tiene acceso.
   - **Out of service:** aula o recurso fuera de servicio.
   - **Part of a room:** equipamiento interno, que no se reserva solo.
3. Para recursos externos, elegir la **cantidad de unidades** (limitada por la disponibilidad).
4. Escribir un **mensaje para la Secretaría** cuando la reserva necesita aprobación.
5. Confirmar.

Detalles del asistente:

- Búsqueda por nombre y opción de mostrar también los recursos no disponibles, con el motivo.
- Aviso inmediato (*Availability changed*) cuando la disponibilidad cambia mientras se está reservando, gracias al tiempo real.
- Si un recurso seleccionado deja de estar libre, se quita de la selección con un aviso.
- Un **Administrator puede reservar en nombre de otro usuario**; la disponibilidad y los permisos se calculan con el rol de ese usuario.

### Regla de reservas pendientes

Una reserva puede incluir varios recursos. **Si alguno requiere aprobación, toda la reserva se envía en una única solicitud y todos sus recursos quedan pendientes** (`AwaitingAproval`), incluidos los que el usuario habría podido reservar directamente. Nunca se mezclan recursos aprobados y pendientes dentro de una misma reserva o solicitud: cuando la Secretaría responde, **todos** pasan juntos a aprobados o a rechazados. Si ningún recurso requiere aprobación, toda la reserva queda aprobada de inmediato.

Esta regla se aplica también en la base de datos: ni siquiera una llamada manual a la API puede aprobar o rechazar un único recurso de una solicitud abierta.

### Consultar reservas

- Pestañas **My Reservations**, **My Requests** (con contador) y **All Reservations** (Administrator y Secretary).
- Dos vistas: **lista** (tarjetas por reserva con todos sus recursos y períodos) y **grilla** (calendario semanal por bloque horario).
- Filtros por **estado** (aprobada, pendiente de aprobación, rechazada), por **momento** (en curso ahora, próximas, completadas) y búsqueda por recurso o usuario.
- Cada recurso muestra su cantidad, su tipo, el número de solicitud (si pertenece a una) y una insignia con su estado.
- Panel de detalle al seleccionar una reserva en la grilla.

### Modificar y cancelar

- **Editar los períodos** de una reserva (se reemplazan todos los períodos de la reserva completa). Solo es posible mientras no haya sido respondida si pertenece a una solicitud; la disponibilidad se vuelve a validar.
- **Quitar un recurso** de una reserva con varios recursos, o **eliminar la reserva completa**. Si una solicitud abierta queda vacía, se elimina.
- Solo el dueño de la reserva o un Administrator pueden modificarla o eliminarla.

---

## 6. Solicitudes de reserva

Pantalla *Reservation Requests* (Secretary y Administrator; el resto de los usuarios ve las suyas en *My Requests*).

- Una **solicitud** agrupa los recursos de una reserva que necesita aprobación, con el mensaje del solicitante.
- Estados de una solicitud: **Open**, **Approved** y **Declined**. Pestañas *Open*, *Closed*, *Approved* y *Declined* con contadores.
- **Insignia con el número de solicitudes abiertas** en el menú lateral.
- Vista de detalle con el solicitante, sus recursos, cantidades y períodos.
- **Detección de conflictos** antes de aprobar: avisa si algún recurso excede su capacidad o si alguno de sus períodos ya está ocupado por reservas aprobadas.
- **Aprobar o rechazar** con una nota opcional para el solicitante (por ejemplo, indicaciones de retiro o motivo del rechazo). Solo un usuario con rol **Secretary** puede responder.
- La respuesta se aplica **a todos los recursos de la solicitud a la vez**. Si al aprobar algún recurso ya no cabe, **no se aprueba nada** y se informa el conflicto.
- Una solicitud solo se responde una vez; después queda cerrada y sus períodos no se pueden modificar.
- El solicitante ve el resultado y la nota de la Secretaría en *My Requests*.
- Mientras la solicitud sigue **abierta**, el solicitante puede **retirarla** (*Withdraw Request*) desde *My Requests*; se eliminan también sus reservas pendientes. Un Administrator puede eliminar solicitudes de otras personas.

---

## 7. Tiempo real

- Conexión **WebSocket** (`/ws`) que se reconecta sola.
- Cuando alguien crea, modifica o elimina usuarios, recursos, períodos, reservas o solicitudes, el resto de los usuarios conectados ve los cambios **sin recargar la página**.
- **Reloj del servidor** sincronizado y mostrado en el menú lateral; se usa para decidir qué períodos ya pasaron y qué reservas están *en curso*, *próximas* o *completadas*, sin depender de la hora del dispositivo.
- El asistente de reservas actualiza la disponibilidad en vivo.

---

## 8. Reglas de integridad

Las reglas del negocio viven en la base de datos (PostgreSQL), por lo que se cumplen sin importar quién use la API:

- **Sin sobreventa:** la suma de unidades aprobadas para un recurso en un período no puede superar su capacidad. Las reservas pendientes no ocupan capacidad hasta ser aprobadas.
- **Concurrencia segura:** las operaciones sobre el mismo recurso se serializan con bloqueos, de modo que dos personas no pueden quedarse con la última unidad.
- **Permisos por recurso** evaluados en la base de datos con la función `user_access`.
- **Solicitudes** solo se responden una vez y solo por una Secretary; las reservas incluidas siguen el estado de su solicitud.
- **Reserva coherente:** todos los recursos de una reserva pertenecen a la misma solicitud o a ninguna.
- Los bloques horarios no se solapan, y un mismo bloque no puede programarse dos veces el mismo día.
- No se pueden eliminar usuarios, recursos ni períodos que estén en uso.
- Los errores de la base de datos se traducen a respuestas HTTP claras (`400` datos inválidos, `403` sin permiso, `409` conflicto) con mensajes comprensibles en la interfaz.

---

## 9. Navegación e interfaz

- Menú lateral según el rol: *Reservations*, *Resources*, *Requests*, *Accounts* y *Class Periods*. Las secciones de gestión solo aparecen para Administrator y Secretary.
- Menú de cuenta con el nombre y el rol de la persona conectada; navegación adaptada a pantallas pequeñas.
- Mensajes de confirmación y de error, confirmaciones antes de acciones destructivas y estados de carga.
- La interfaz está en inglés.

---

## 10. Referencia de la API

Todas las rutas, salvo las públicas, exigen el encabezado `Authorization: Bearer <token de acceso de Cognito>`. «Cualquiera» significa cualquier usuario autenticado.

**Públicas**

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/` | Información básica de la API |
| GET | `/health` | Estado de la API y de la conexión a la base de datos |
| GET | `/api/time` | Hora del servidor |
| GET (WebSocket) | `/ws` | Eventos en tiempo real |

**Metadatos y perfil**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| GET | `/api/me` | Cualquiera | Datos de la cuenta conectada |
| GET | `/api/meta` | Cualquiera | Valores de los enumerados, matriz de permisos y conteos |
| GET | `/api/permission-matrix` | Cualquiera | Matriz de permisos |

**Cuentas**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| GET | `/api/users` | Administrator, Secretary | Lista (filtro `?role=`) |
| GET | `/api/users/:id` | Administrator, Secretary, o la propia persona | Detalle |
| POST | `/api/users` | Administrator; Secretary solo educadores y estudiantes | Crea la cuenta |
| PATCH | `/api/users/:id` | Administrator; Secretary solo educadores y estudiantes | Edita nombre, correo, rol o contraseña |
| DELETE | `/api/users/:id` | Ídem (nunca la propia cuenta) | Elimina la cuenta |

**Recursos**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| GET | `/api/resources` | Cualquiera | Lista con capacidad (filtro `?type=`) |
| GET | `/api/resources/:id` | Cualquiera | Detalle |
| GET | `/api/resources/:id/access` | Administrator, Secretary, o la propia persona | Acceso (directo/solicitud) y capacidad para un usuario (`?userId=`) |
| POST / PATCH | `/api/resources/rooms[/:id]` | Administrator, Secretary | Crea o edita un aula |
| POST / PATCH | `/api/resources/internal[/:id]` | Administrator, Secretary | Crea o edita equipamiento interno |
| POST / PATCH | `/api/resources/external[/:id]` | Administrator, Secretary | Crea o edita un recurso externo |
| DELETE | `/api/resources/:id` | Administrator, Secretary | Elimina un recurso |
| GET | `/api/internal-allocations` | Cualquiera | Equipamiento por aula (filtros `?internalResourceId=`, `?roomId=`) |
| PUT / DELETE | `/api/internal-allocations/:internalResourceId/rooms/:roomId` | Administrator, Secretary | Define o quita el equipamiento de un aula |

**Períodos de clase**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| GET | `/api/class-periods` | Cualquiera | Lista de bloques |
| POST / DELETE | `/api/class-periods[/:id]` | Administrator, Secretary | Crea o elimina un bloque |
| GET | `/api/scheduled-periods` | Cualquiera | Períodos programados (filtros `?date=`, `?classPeriodId=`) |
| POST | `/api/scheduled-periods` | Cualquiera | Programa un bloque en una fecha (lo hace el asistente al reservar) |
| DELETE | `/api/scheduled-periods/:id` | Administrator, Secretary | Elimina un período programado |

**Reservas**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| POST | `/api/bookings` | La propia persona o un Administrator | Crea una reserva con varios recursos. Si alguno requiere aprobación, crea una solicitud y deja **todo** pendiente. Devuelve `booking_id`, `reservation_request_id` y `status` |
| PUT | `/api/bookings/:bookingId/periods` | Dueño o Administrator | Reemplaza los períodos de toda la reserva |
| DELETE | `/api/bookings/:bookingId` | Dueño o Administrator | Elimina toda la reserva |
| GET | `/api/reservations` | Cualquiera | Lista (filtros `?userId=`, `?resourceId=`, `?status=`, `?requestId=`) |
| GET | `/api/reservations/:id` | Cualquiera | Detalle con sus períodos |
| POST | `/api/reservations` | La propia persona o un Administrator | Crea un recurso reservado, directo o dentro de una solicitud |
| PUT | `/api/reservations/:id/periods` | Dueño o Administrator | Reemplaza los períodos de un recurso reservado |
| PATCH | `/api/reservations/:id/status` | Administrator, Secretary | Cambia el estado de una reserva directa (solo vía API; las reservas de una solicitud siguen siempre a su solicitud) |
| DELETE | `/api/reservations/:id` | Dueño o Administrator | Elimina un recurso reservado |

**Solicitudes**

| Método | Ruta | Quién | Descripción |
| --- | --- | --- | --- |
| GET | `/api/reservation-requests` | Administrator y Secretary ven todas; el resto, solo las suyas | Lista (filtros `?status=`, `?requesterId=`) |
| GET | `/api/reservation-requests/:id` | Solicitante, Administrator o Secretary | Detalle con sus reservas |
| POST | `/api/reservation-requests` | La propia persona o un Administrator | Crea una solicitud abierta, opcionalmente con recursos |
| PATCH | `/api/reservation-requests/:id/answer` | **Solo Secretary** | Aprueba o rechaza |
| DELETE | `/api/reservation-requests/:id` | Solicitante o Administrator | Elimina la solicitud y sus reservas |
