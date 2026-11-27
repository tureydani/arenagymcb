# apkarenagym: app móvil cliente/entrenador sobre Gimnasioarena

**Repos afectados:** `Gimnasioarena` (backend, agrega bloque `/api/cliente/*` y amplía roles de staff) y `apkarenagym` (Flutter, nuevo, vacío). Copia de este documento en `apkarenagym/docs/2026-11-26-apkarenagym-design.md`.

**v2 (esta revisión):** incorpora el documento del Proyecto de Grado (`PG_DanielQuentaEscobar2.docx`, §3.4.2–3.4.6) como fuente de requerimientos (RF/RNF/RN) y flujos (Diagramas 11–15). Orden de verdad cuando algo choca: (1) esquema SQL real (`arena_gym_schema.sql`, verificado en código), (2) el documento del PG, (3) la v1 de este spec. Cambios marcados **[v2]**.

## 1. Intent

`arenagymapk` es una app Flutter funcionando contra un backend viejo (`frontend-gym`, API en `/api/cliente` y `/administrativos`). Gimnasioarena es el backend nuevo (Next.js + Postgres/Supabase) donde se está migrando toda la gestión del gimnasio, pero hoy **solo tiene API de staff** (`personal`) — no existe ningún endpoint para que un cliente (socio) se loguee o vea sus propios datos desde el celular.

Esta tarea construye:
- En Gimnasioarena: autenticación y endpoints de cliente (`/api/cliente/*`), siguiendo las convenciones ya establecidas (`ESTRUCTURA.md`: `respuestaErrorDb`, `listarPaginado`, Sequelize, nombres en español igual al esquema SQL), y amplía los permisos de staff para que el rol `ENTRENADOR` pueda usarlos desde la app.
- En `apkarenagym`: una app Flutter nueva (no una copia de carpeta) con dos modos (Cliente / Entrenador) que replica la estructura, pantallas, paleta y convenciones visuales de `arenagymapk`, adaptada a los nombres de campo reales de Gimnasioarena.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Cliente: activar cuenta, login, consentimiento informado (aceptar/revocar), ver/editar perfil, membresía vigente, asistencias (resumen + generar QR), notificaciones, rutina activa del día (marcar cumplimiento), historial de evaluaciones y **metas (solo lectura — [v2])**.
- Entrenador (rol `ENTRENADOR` de `personal`): consultar sus clientes, registrar evaluación física, **definir/actualizar metas ([v2], antes decía "cliente" por error — las metas las define el entrenador, RF-37)**, **asignar rutina manual y, con revisión, rutina propuesta por IA ([v2], antes fuera de alcance)**, consultar cumplimiento e historial. Reutiliza el login de staff que ya existe.
- Paleta, tipografía y estilo de `arenagymapk` (ya es idéntica a la de Gimnasioarena web — confirmado byte a byte en `app_theme.dart` vs `globals.css`, y contra §3.4.6 del PG).

**Non-goals (de esta tarea, no "nunca")**
- Módulo de progreso con fotos/IA de pose (`evaluacion_foto`, `metricas_fisicas`, `pose_analysis_service`, comparador con fotos). Ya se estaba retirando de `arenagymapk`/`frontend-gym` sin commitear; no se repone aquí.
- Catálogo de "tipos de medición" flexible (`tipos-medicion`, `catalogo_tipos_medicion_screen.dart`): no existe tabla equivalente en Gimnasioarena, que usa columnas fijas en `evaluaciones` (peso_kg, altura_cm, cintura_cm, etc. más `dias_disponibles`, `minutos_por_sesion`, `restricciones` — **[v2]** ver §6.6). Se descarta, no se migra.
- El escáner de QR de asistencia en el panel web (lo hace el Recepcionista, GA-08) — **[v2]** fuera de esta tarea de Flutter; el endpoint de backend que lo recibe sí se construye y se prueba con curl (§6.3).
- Caja, pagos, ventas, productos, Telegram/conversaciones, auditoría — todo staff/back-office puro, no tiene pantalla de cliente ni de entrenador-móvil hoy; fuera de alcance.

**Ya no es "non-goal" (entró al alcance en v2):** propuestas de rutina con IA (Gemini) y asignación de rutinas (manual primero, con IA después) — ver §4.2 y §9.

**Anti-goals**
- Que un cliente pueda leer o escribir datos de otro cliente cambiando un ID en la URL/body.
- Que el token de cliente sirva contra un endpoint de staff, o viceversa.
- Que el JWT de ENTRENADOR dé acceso a caja, pagos, ventas, productos, personal, anulaciones, auditoría o conversaciones.
- Tocar el esquema SQL para volver a meter conceptos ya descartados (fotos, catálogo de mediciones).

## 3. Constraints

- Node/Next.js 16 (Edge Runtime en `proxy.ts`, usa `jose` no `jsonwebtoken`), Sequelize contra Postgres/Supabase.
- Todo nombre de campo en la API de cliente sigue el nombre de columna real del esquema SQL (convención ya fijada en `ESTRUCTURA.md`), **no** los nombres viejos de `frontend-gym` — la capa de traducción vive en los modelos Dart, no en la API.
- `registros_cumplimiento.completado` es `BOOLEAN`; no se agrega columna de "parcial" ni de autor (ver §6.7).
- `evaluaciones` no tiene consentimiento opcional: el trigger `fn_exigir_consentimiento` bloquea el INSERT si el cliente no tiene `consentimiento_at` vigente y `consentimiento_revocado_at IS NULL` — la pantalla de entrenador debe mostrar ese error tal cual lo devuelve el trigger (usar `respuestaErrorDb`, que ya traduce `RAISE EXCEPTION` a 422 con el mensaje original). El mismo trigger protege `propuestas_rutina`.
- `rutinas` e `metas` tienen índice único parcial de "una activa por cliente/medida" (`uq_rutina_activa`, `uq_meta_activa`) — toda creación debe manejar el 409 que eso produce.
- **[v2]** `rutina_ejercicios.dia` (SMALLINT 1–7) es el **día de la rutina**, no el día calendario de la semana — ver corrección en §7.
- **[v2]** RNF-15 / RN-15: todo cálculo de fecha de negocio (racha, `diasDelMes`, `fecha` de cumplimiento, vencimientos) usa `America/La_Paz`, igual que ya hace `hoy_bolivia()` en la DB. Montos en Bs (no aplica a este módulo, que no mueve dinero).
- **[v2]** RNF-14/RNF-16/RN-11: a Gemini solo se envía el perfil anonimizado (`propuestas_rutina.perfil_enviado`, el CHECK de la tabla ya impide incluir nombre/apellido/CI/teléfono/email/id_cliente); ninguna rutina generada por IA llega al cliente sin que un entrenador la revise y la asigne.

## 4. Enfoque

### 4.1 Patrón de autenticación (sin cambios respecto a v1)

Espejo exacto del patrón que Gimnasioarena ya usa para `personal`, aplicado a `clientes`:

| Pieza staff (ya existe) | Pieza cliente (nueva) |
|---|---|
| `lib/auth/personalAuth.js` (`PERSONAL_JWT_SECRET`) | `lib/auth/clienteAuth.js` (`CLIENTE_JWT_SECRET`, secreto **distinto**) |
| `POST /api/personal/login` | `POST /api/cliente/login` |
| — | `POST /api/cliente/activar-cuenta` |
| `exigirRol(payload, roles)` | no aplica igual (un solo "rol": cliente); cada handler saca `id_cliente` del propio JWT |
| `app/api/<recurso>/route.js` (lista todos, filtra por query) | `app/api/cliente/<recurso>/route.js` (filtra siempre por el propio `id_cliente` del token) |

No hay arquitecturas alternativas reales: apuntar la app a los endpoints de staff reusando el JWT de `personal` rompería el modelo de permisos de la base. El entrenador sí reusa `POST /api/personal/login` tal cual — no se duplica.

### 4.2 Roles y acceso en la app **[v2, nuevo]**

Un solo APK, dos modos. La pantalla de login tiene un selector **Cliente / Personal**.

| Quién entra | Credenciales | Endpoint de login | Resultado |
|---|---|---|---|
| Cliente | teléfono + contraseña | `POST /api/cliente/login` | Modo Cliente |
| Personal con `ENTRENADOR` en `roles` | `usuario` + contraseña | `POST /api/personal/login` (ya existe) | Modo Entrenador |
| Personal sin `ENTRENADOR` (solo `ADMIN` o `RECEPCION`) | `usuario` + contraseña | `POST /api/personal/login` | La app muestra "Tu rol usa el panel web" y no guarda sesión |
| Personal con `ENTRENADOR` + `ADMIN` | igual | igual | Modo Entrenador en la app (el panel de administración completo sigue siendo solo web) |

Reglas de acceso por rol (se prueban con casos negativos, ver §10):
- `personal.roles` es un array; `ADMIN` hereda `RECEPCION` (RF-01) pero **no** hereda `ENTRENADOR` a efectos de esta app — la condición de entrada a modo Entrenador es literalmente `roles.contains('ENTRENADOR')`.
- El JWT de `ENTRENADOR` sigue siendo un JWT de `personal`: no se crea un rol nuevo en la DB. **Confirmado en el código real** (`grep exigirRol` sobre `src/app/api/`): `evaluaciones`, `metas`, `metas/[id]`, `rutinas`, `rutinas/[id]`, `rutinas/[id]/archivar`, `registros-cumplimiento` y `registros-cumplimiento/[id]` **ya** tienen `exigirRol(['ADMIN','ENTRENADOR'])` — no hay que tocarlos. `clientes` y `maquinas` no tienen ningún `exigirRol` hoy (abiertos a cualquier `personal` autenticado, a propósito según `ESTRUCTURA.md`) — tampoco hay que tocarlos para que el entrenador pueda leerlos. Lo único nuevo de este punto es el recorte de campos de `GET /api/clientes` (abajo) y los endpoints de `propuestas_rutina` (§7.9, sin `exigirRol` todavía porque no existen). Ningún endpoint de caja, pagos, ventas, productos, personal o auditoría tiene ni debe tener `'ENTRENADOR'` en su lista de roles.
- Para `ENTRENADOR`, `GET /api/clientes` (ya existe, de staff) debe devolver solo campos mínimos cuando quien llama no es `ADMIN`/`RECEPCION`: `id_cliente, nombre, apellido, foto_perfil_url, activo`, y el estado de consentimiento (`consentimiento_at IS NOT NULL AND consentimiento_revocado_at IS NULL`) — nunca `password_hash`, código de activación, intentos fallidos ni nada de pagos. Esto es un cambio al endpoint existente, no uno nuevo.
- `id_entrenador` en `evaluaciones`, `metas`, `rutinas` y `propuestas_rutina` lo pone siempre el servidor desde `payload.id_personal` del JWT verificado, nunca el body.

## 5. Seguridad del bloque cliente (sin cambios de fondo respecto a v1)

1. **Secreto y claim separados**: `CLIENTE_JWT_SECRET` ≠ `PERSONAL_JWT_SECRET`. El payload firmado incluye `{ id_cliente, rol: 'CLIENTE' }`. `verificarAuthCliente(request)` rechaza (401) cualquier token sin `rol === 'CLIENTE'` o firmado con el secreto equivocado.
2. **`id_cliente` siempre del token, nunca de la URL/body**: todo `WHERE id_cliente = payload.id_cliente` sale exclusivamente del JWT verificado. Rutas con un id en la URL (ej. `/registros-cumplimiento?id_rutina_ejercicio=`) verifican además que el recurso pertenezca al propio cliente antes de devolverlo (404, no 403).
3. **`proxy.ts`**: agregar `/api/cliente/login` y `/api/cliente/activar-cuenta` a `RUTAS_PUBLICAS`. Hoy `proxy.ts` tiene un solo chequeo (`verificarAuthPersonal`) para todo `/api/*` no público — eso **no** alcanza para el bloque cliente. Hay que agregar una rama: si el path empieza con `/api/cliente/`, llamar `verificarAuthCliente` en vez de `verificarAuthPersonal`; el resto de `/api/*` sigue como está.
4. **Activar cuenta con código de un solo uso — desviación deliberada del documento (ver §11 Discrepancias)**: el flujo del PG (RF-02, Diagrama 14) describe activar solo con teléfono + contraseña nueva. Esta tarea **endurece** eso porque activar solo con el teléfono es débil (cualquiera que sepa el teléfono de un socio podría tomar la cuenta):
   - Columna nueva `clientes.codigo_activacion VARCHAR(10)` + `codigo_activacion_expira TIMESTAMPTZ` (migración SQL aparte, documentada en el PR de backend).
   - El personal, al dar de alta al cliente (ya existe `POST /api/clientes`), genera el código (6 dígitos) y lo muestra en pantalla/lo entrega en persona.
   - `POST /api/cliente/activar-cuenta` exige `{telefono, codigo, password}`; valida código + no vencido (15 min), limpia el código al usarlo. Si el teléfono no existe o ya está activado, responde el mismo mensaje genérico ("Acude a recepción") para no filtrar cuál de los dos casos fue.
5. **Rate limit de login**: `clientes.intentos_fallidos SMALLINT DEFAULT 0` + `bloqueado_hasta TIMESTAMPTZ` (mismas columnas nuevas). 5 intentos fallidos → bloqueo de 15 minutos. No se toca `personal` en esta tarea.
6. **QR de asistencia validado en servidor**: `GET /api/cliente/asistencia-qr` firma un JWT corto (120s) `{id_cliente, iat}` con un secreto dedicado `QR_ASISTENCIA_SECRET`. `POST /api/asistencias/qr` (staff, nuevo, lo llama el Recepcionista desde el panel web al escanear — **[v2]** el escaneo en sí no es parte de esta tarea de Flutter) decodifica, verifica expiración y **delega en la misma lógica de creación que ya usa `POST /api/asistencias`** (membresía vigente, límite de accesos, una por día) — no la duplica ni la bypassea.

## 6. Flujos que debe cubrir la app **[v2, nuevo — del Diagrama 12 y 14 del PG]**

**Cliente (Diagrama 14):** activar cuenta (teléfono + código + contraseña) → leer y aceptar consentimiento (se guarda `consentimiento_at` y `consentimiento_version`) → panel con: QR de ingreso, membresía vigente (días restantes, asistencias usadas), rutina del día (marcar series, repeticiones y peso), evaluaciones y metas (lectura), notificaciones, perfil. Puede revocar el consentimiento en cualquier momento (`consentimiento_revocado_at`) — desde entonces no se crean evaluaciones ni propuestas nuevas hasta que vuelva a aceptar; puede seguir usando el resto de la app con un aviso visible en Perfil.

**Entrenador (Diagrama 12):**
1. Buscar/consultar cliente → ficha (resumen, evaluaciones, metas, rutina, cumplimiento).
2. Si no hay consentimiento vigente, la app lo muestra de antemano ("Pídele que lo acepte en su propia app") y bloquea los botones de evaluar/proponer. Si igual se intenta y el trigger rechaza, se muestra su mensaje tal cual (422, `respuestaErrorDb`).
3. Registrar evaluación (medidas según enfoque, enfoque, días disponibles, minutos por sesión, restricciones, observaciones).
4. Definir o actualizar metas (una activa por medida; el 409 de `uq_meta_activa` se muestra legible).
5. Asignar rutina por dos caminos:
   - **Manual (SF-08, se construye primero, no depende de Gemini):** elegir máquinas del catálogo (solo `operativa = true`), definir día de la rutina (1–7), orden, series (1–10), repeticiones (1–100), descanso y notas.
   - **Con IA (SF-05 a SF-07):** solicitar propuesta → revisar → aceptar, modificar o rechazar (motivo obligatorio) → evaluar con rúbrica (cumple sí/no, puntaje 1–5) → asignar.
6. Al asignar (cualquiera de los dos caminos): en una transacción, la rutina activa anterior pasa a `ARCHIVADA`, la nueva queda `ACTIVA` (RN-12) y se crea la notificación `RUTINA_ASIGNADA` al cliente (con `clave_dedup` para que el cron no la duplique si ya existe una igual).
7. Consultar cumplimiento e historial de actividades del cliente (SF-09, SF-10).

La IA solo propone: nada llega al cliente sin la revisión del entrenador (RN-11, RNF-16). La app Flutter **nunca** llama a Gemini directamente — todo pasa por el backend.

## 7. Endpoints nuevos o ajustados

Formato de error consistente con el resto de la API (`respuestaErrorDb` / 401 / 403 / 404 ya usados en `/api/*`):
```json
{ "error": "mensaje legible" }
```
Listados paginados devuelven el shape ya usado por `listarPaginado`: `{ "data": [...], "total": 0, "page": 1, "limit": 20 }`. Los endpoints de cliente de esta sección casi no listan (son todos "lo mío"), así que la mayoría no pagina.

### 7.1 Auth / Activación (`/api/cliente/*`, público)

**`POST /api/cliente/login`**
```json
// request
{ "telefono": "71234567", "password": "miClave123" }
// 200
{ "token": "eyJ...", "cliente": { "id_cliente": 12, "nombre": "Ana", "apellido": "Pérez", "telefono": "71234567", "email": "ana@mail.com", "foto_perfil_url": null } }
// 401
{ "error": "Teléfono o contraseña incorrectos" }
// 423 (bloqueado)
{ "error": "Cuenta bloqueada temporalmente. Intenta de nuevo en 12 minutos." }
```

**`POST /api/cliente/activar-cuenta`**
```json
// request
{ "telefono": "71234567", "codigo": "482913", "password": "miClave123" }
// 200
{ "message": "Cuenta activada correctamente." }
// 422
{ "error": "Código inválido o vencido" }
```

### 7.2 Consentimiento informado **[v2, nuevo — RF-38, SF-17, RN-09]**

- **`GET /api/cliente/consentimiento`** → `{ "vigente": true, "version_aceptada": "1.0", "aceptado_at": "2026-11-01T10:00:00Z", "revocado_at": null, "version_actual": "1.0", "texto": "..." }`. `version_actual`/`texto` salen de una constante en el backend (no hay tabla de versiones de consentimiento en el esquema; se agrega como constante versionada en el código, no en la DB).
- **`POST /api/cliente/consentimiento`** `{ "version": "1.0" }` → fija `consentimiento_at = now()`, `consentimiento_version = version`, limpia `consentimiento_revocado_at`. Rechaza (422) si `version` no coincide con la versión actual del backend.
- **`POST /api/cliente/consentimiento/revocar`** → fija `consentimiento_revocado_at = now()` (no borra `consentimiento_at` histórico, igual que ya hace `PATCH /api/clientes/[id]/consentimiento` del lado staff — revisar si se puede compartir esa lógica en vez de duplicarla).

### 7.3 Perfil

**`GET /api/cliente/perfil`**
```json
// 200
{
  "cliente": { "id_cliente": 12, "nombre": "Ana", "apellido": "Pérez", "telefono": "71234567", "email": "ana@mail.com", "foto_perfil_url": null, "fecha_nacimiento": "1998-04-02" },
  "membresia_activa": {
    "id_registro": 55, "plan": "Mensual", "fecha_inicio": "2026-11-01", "fecha_fin": "2026-12-01",
    "dias_restantes": 5, "limite_asistencias": null, "asistencias_usadas": 10
  },
  "consentimiento": { "vigente": true, "version_aceptada": "1.0" }
}
```
`membresia_activa` sale de `v_membresias_vigentes WHERE id_cliente = :propio`; `null` si no tiene membresía vigente.

**`PATCH /api/cliente/perfil`** — solo `{telefono?, email?, foto_perfil_url?}` (nunca `activo`, `fecha_nacimiento`, `password_hash`, consentimiento).

### 7.4 Asistencias

**`GET /api/cliente/asistencias?mes=YYYY-MM`**
```json
// 200
{ "mes": "2026-11", "totalMes": 12, "totalHistorico": 140, "racha": 4, "ultimaVisita": "2026-11-25", "diasDelMes": ["2026-11-01", "2026-11-03"] }
```
Calculado en el handler sobre `asistencias WHERE id_cliente = :propio AND NOT anulado`, en hora de Bolivia (RN-15).

**`GET /api/cliente/asistencia-qr`** → `{ "token": "eyJ...", "expiraEnSegundos": 120 }`.

**`POST /api/asistencias/qr`** (staff, nuevo — lo usa el Recepcionista desde el panel web, GA-08; el escáner web en sí no es parte de esta tarea de Flutter) — delega en la misma lógica de `POST /api/asistencias`:
```json
// 201
{ "id_asistencia": 901, "cliente": "Ana Pérez", "fecha_hora": "2026-11-26T14:03:00Z" }
// 409 (uq_asistencia_dia)
{ "error": "El cliente ya registró asistencia hoy" }
// 422 (sin membresía vigente o límite alcanzado)
{ "error": "El cliente no tiene una membresía vigente" }
// 410
{ "error": "QR expirado, pide que lo vuelva a generar" }
```

### 7.5 Notificaciones

Modelo Sequelize nuevo `notificacion.js` (tabla ya existe, tipos reales `VENCIMIENTO_PROXIMO | MEMBRESIA_VENCIDA | RUTINA_ASIGNADA` — las crean el cron diario, RF-09, y la asignación de rutina, §6 punto 6; no estarán vacías en producción).
- **`GET /api/cliente/notificaciones`** → `[{ id_notificacion, tipo, titulo, mensaje, leida, created_at }]`, `created_at DESC`.
- **`PATCH /api/cliente/notificaciones/:id`** `{leida}` → fila actualizada (404 si no es del propio cliente).
- **`PATCH /api/cliente/notificaciones/marcar-todas-leidas`** → `{ "cantidad": 7 }`.
- **`DELETE /api/cliente/notificaciones/:id`** → `{ "message": "Notificación eliminada" }`.

### 7.6 Rutina activa / historial / cumplimiento

**`GET /api/cliente/rutina-activa`**
```json
{
  "id_rutina": 9, "nombre": "Plan Ana", "objetivo": "Hipertrofia", "estado": "ACTIVA",
  "fecha_inicio": "2026-11-01", "fecha_fin": null,
  "ejercicios": [
    { "id_rutina_ejercicio": 44, "dia": 1, "orden": 1, "ejercicio": "Press banca",
      "maquina": { "id_maquina": 3, "nombre": "Press plano", "grupo_muscular": "Pecho" },
      "series": 4, "repeticiones": 10, "descanso_seg": 90, "notas": null,
      "ultimo_cumplimiento": { "fecha": "2026-11-24", "completado": true, "peso_usado_kg": 40.0 } }
  ]
}
```
`dia` es el **día de la rutina (1–7)**, no el día calendario de la semana — la app muestra "Día 1, Día 2…" y calcula "rutina de hoy" como el siguiente día después del último con cumplimiento registrado (por defecto), con un selector manual para cualquier otro día.

**`GET /api/cliente/rutinas`** (historial, incluye `ARCHIVADA`) → mismo shape en lista.

**`POST /api/cliente/registros-cumplimiento`**
```json
// request
{ "id_rutina_ejercicio": 44, "completado": true, "series_realizadas": 4, "repeticiones_realizadas": 10, "peso_usado_kg": 40.0, "observaciones": null }
// 201
{ "id_cumplimiento": 900, "fecha": "2026-11-26", "completado": true }
// 403 (el ejercicio no es de la rutina activa del cliente autenticado)
{ "error": "Este ejercicio no pertenece a tu rutina activa" }
```
No se agrega columna `registrado_por`: quién reportó (cliente vs entrenador) no se persiste — ya lo decide el endpoint usado, no hace falta guardarlo de nuevo en la fila.

**`GET /api/cliente/registros-cumplimiento?id_rutina_ejercicio=44`** (historial del propio ejercicio, opcional).

### 7.7 Evaluaciones (medidas básicas, sin fotos) — **[v2: campos completados]**

**`GET /api/cliente/evaluaciones`** → lista propia, `fecha DESC`:
```json
[{ "id_evaluacion": 30, "fecha": "2026-11-20", "peso_kg": 70.5, "altura_cm": 165, "cintura_cm": 78, "cadera_cm": null, "pecho_cm": null, "brazo_cm": null, "muslo_cm": null,
   "enfoque": "PERDIDA_GRASA", "dias_disponibles": 4, "minutos_por_sesion": 60, "restricciones": null, "observaciones": null }]
```
`restricciones` es dato sensible (lesiones/condiciones médicas) — solo lo ve el propio cliente (este endpoint) y el personal autorizado (RNF-14); nunca se envía a Gemini (ya lo impide el CHECK de `propuestas_rutina.perfil_enviado`, que no incluye texto libre de restricciones, solo lo que el entrenador decide resumir al pedir la propuesta — ver §7.9).

Sin endpoint de comparación en esta iteración (ese cálculo es parte de lo que se difiere con "progreso"); el cliente Flutter puede restar el valor contra la fila anterior localmente si se quiere un delta simple.

### 7.8 Metas — **[v2: cliente solo lee, entrenador define]**

- **`GET /api/cliente/metas`** → propias, solo lectura. Se elimina `POST`/`PATCH` del lado cliente (v1 los tenía por error; `metas.id_entrenador` es `NOT NULL`, las metas las define el entrenador — RF-37, SF-04).
- Crear/actualizar metas es responsabilidad del entrenador — ver §7.10 (staff, revisar si `POST/PATCH /api/metas` ya existe o hay que crearlo).
- Se descarta el campo `descripcion` (no existe columna en `metas`; llamada de diseño igual que en v1).

### 7.9 Propuestas de rutina con IA **[v2, nuevo — RF-39 a RF-41, SF-05 a SF-07]**

- **`POST /api/propuestas-rutina`** `{ id_evaluacion }` (staff, `ENTRENADOR`): el servidor deriva `id_cliente` de la evaluación, verifica consentimiento vigente (el trigger lo hace de todas formas, pero conviene chequearlo antes para no gastar la llamada a Gemini), arma `perfil_enviado` **sin** nombre, apellido, CI, teléfono, correo ni `id_cliente` (el CHECK de la tabla lo exige), hace **una sola** solicitud a Gemini (RNF-17) con el catálogo de máquinas `operativa = true`, valida la respuesta (esquema JSON, máquinas existentes y operativas, series 1–10, repeticiones 1–100, días ≤ `dias_disponibles` de la evaluación) y guarda `PENDIENTE` o, si la validación falla, `ERROR_IA` (y el entrenador sigue por el camino manual).
- **`GET /api/propuestas-rutina?id_cliente=&estado=`** y **`GET /api/propuestas-rutina/:id`** (staff).
- **`PATCH /api/propuestas-rutina/:id/revisar`** `{ decision: 'ACEPTAR'|'MODIFICAR'|'RECHAZAR', motivo_rechazo?, cumple_rubrica?, puntaje_rubrica?, ejercicios? }` — `motivo_rechazo` obligatorio si `RECHAZAR` (ya lo exige el CHECK de la tabla); si `MODIFICAR`, trae los ejercicios ajustados. Fija `id_revisor` y `fecha_revision`. Si la decisión es `ACEPTAR`/`MODIFICAR`, este mismo endpoint (o uno encadenado `POST /api/rutinas` con `origen: 'IA_REVISADA', id_propuesta`) ejecuta la asignación de §6 punto 6 en una transacción.
- `GEMINI_API_KEY`/`GEMINI_MODEL` solo como variables de entorno del servidor (RNF-02). La app Flutter nunca llama a Gemini.

### 7.10 Resto de pantallas de entrenador — mayormente sin backend nuevo, confirmado contra `src/app/api/`

- Buscar cliente → `GET /api/clientes?q=` (ya existe; ver §4.2 para el recorte de campos cuando quien llama es `ENTRENADOR`).
- **Resumen de un cliente** (última evaluación, metas activas, rutina activa, estado de consentimiento) → preferible un endpoint nuevo `GET /api/clientes/:id/resumen` en vez de 4 llamadas encadenadas; si no existe, se agrega.
- Catálogo de máquinas, solo lectura, `operativa = true` → `GET /api/maquinas` (ya existe, verificar si ya filtra o hay que pasar `?operativa=true`).
- Evaluaciones: **confirmado en el código** — `POST /api/evaluaciones` ya acepta los 7 campos de medida + `enfoque`/`dias_disponibles`/`minutos_por_sesion`/`restricciones`/`observaciones`, ya exige `exigirRol(['ADMIN','ENTRENADOR'])` y ya pone `id_entrenador` desde el token — nada que tocar. Listar por cliente → `GET /api/evaluaciones?id_cliente=` (confirmado, mismo nombre de query param).
- Metas: **confirmado en el código** — `POST /api/metas` ya acepta `id_cliente, tipo_medida, valor_inicial, valor_objetivo, fecha_objetivo`, ya exige `exigirRol(['ADMIN','ENTRENADOR'])` y ya pone `id_entrenador` desde el token — nada que tocar. Falta por confirmar si `PATCH /api/metas/:id` ya existe (no se revisó `[id]/route.js`); si no, se agrega limitado a `valor_actual`/`estado`.
- Rutinas: **confirmado en el código real, y es un gap real, no solo "verificar"** — `POST /api/rutinas` ya existe, ya tiene `exigirRol(['ADMIN','ENTRENADOR'])`, ya valida máquinas/rangos/duplicados de día+orden y ya crea `rutina_ejercicios` en la misma transacción, pero: (1) **siempre** crea con `origen: 'MANUAL'` hardcodeado — no acepta `'IA_REVISADA'`/`id_propuesta` todavía; (2) **no archiva** la rutina `ACTIVA` anterior — hoy, si el cliente ya tiene una activa, el índice único `uq_rutina_activa` simplemente rechaza el `INSERT` (se devuelve "el cliente ya tiene una rutina activa"); archivar sigue siendo un paso manual aparte (`PATCH /api/rutinas/[id]/archivar`, que sí existe y funciona); (3) **no crea** la notificación `RUTINA_ASIGNADA`. Los tres puntos hay que agregarlos para cumplir RN-12 y RF-42 tal como los describe el PG (archivar + asignar + notificar en una sola operación): dentro de la misma `sequelize.transaction()` que ya envuelve la creación, archivar primero la rutina activa del cliente si existe, aceptar `origen`/`id_propuesta` en el body, y crear la fila de `notificaciones` con su `clave_dedup`.
- Cumplimiento: `GET /api/registros-cumplimiento?id_rutina=` (ya existe, filtra por rutina no por cliente directo — la pantalla primero resuelve la rutina activa del cliente, dos llamadas encadenadas).

## 8. Tabla de mapeo de campos (Dart viejo → columna real nueva → Dart nuevo)

| Entidad | Campo en `arenagymapk` (Dart/API vieja) | Columna real en Gimnasioarena | Campo Dart nuevo | Nota |
|---|---|---|---|---|
| Cliente/Usuario | `id_usuario` | `id_cliente` | `idCliente` | |
| | `email_verificado` | *(no existe)* | — | se elimina |
| | `foto_perfil` | `foto_perfil_url` | `fotoPerfilUrl` | |
| | `fecha_registro` | `created_at` | `createdAt` | |
| Membresía | `Membresia.tipo` | `membresias.nombre` (expuesto como `plan` en `v_membresias_vigentes`) | `plan` | |
| | `MembresiaActiva.idRegistro` | `id_registro` | `idRegistro` | igual |
| Notificación | `fecha_creacion` | `created_at` | `createdAt` | |
| | `fecha_lectura` | *(no existe columna)* | — | se elimina; `leida` booleano basta |
| | `referencia_id` | *(no existe)* | — | se elimina |
| Plan/Rutina | `PlanEntrenamiento` (con versión) | `rutinas` (sin versión, `estado` ACTIVA/ARCHIVADA) | `RutinaActiva` | el "versionado" se reemplaza por "una activa + historial archivado" |
| | `Rutina.diaSemana` (texto: lunes, martes…) | `rutina_ejercicios.dia` (SMALLINT 1-7) | `dia` (int) | **[v2, corregido]** `dia` es el día **de la rutina** (1º, 2º… día de entrenamiento), no el día calendario — la app muestra "Día 1, Día 2…", no traduce a lunes–domingo |
| | `DetalleRutina.idEjercicio` + catálogo `Ejercicio` | `id_maquina` + catálogo `maquinas` | `idMaquina` | catálogo de ejercicios se reemplaza por máquinas |
| | `DetalleRutina.cargaSugerida` | *(no existe columna)* | — | se elimina; solo se registra `peso_usado_kg` real al cumplir |
| | `RegistroEntrenamiento.estado` (3 valores) | `registros_cumplimiento.completado` (bool) | `completado` | decisión ya tomada: 2 estados |
| | `RegistroEntrenamiento.registradoPor` | *(no existe columna)* | — | se elimina |
| Evaluación | `Evaluacion.mediciones` (lista vía `tipos_medicion`) | columnas fijas `peso_kg, altura_cm, pecho_cm, cintura_cm, cadera_cm, brazo_cm, muslo_cm` | campos planos | se elimina el catálogo flexible |
| | `Evaluacion.objetivo` | `enfoque` (ENUM fijo) | `enfoque` | valores fijos `HIPERTROFIA\|FUERZA\|PERDIDA_GRASA\|SALUD_GENERAL\|OTRO` |
| | *(no existía)* | `dias_disponibles`, `minutos_por_sesion`, `restricciones`, `id_entrenador` | `diasDisponibles`, `minutosPorSesion`, `restricciones`, `idEntrenador` | **[v2, nuevos]** |
| Meta | `Meta.tipoMeta` | `tipo_medida` (ENUM `PESO\|CINTURA\|CADERA\|PECHO\|BRAZO\|MUSLO`) | `tipoMedida` | |
| | `Meta.descripcion` | *(no existe)* | — | se elimina |
| | *(creación/edición en modo cliente)* | `id_entrenador NOT NULL` | — | **[v2]** la creación/edición se mueve al modo Entrenador; el cliente solo lee |
| Entrenador/staff | `Administrativo.idAdmin` | `id_personal` | `idPersonal` | |
| | `Administrativo.rol` (string único) | `personal.roles` (array) | `roles` (`List<String>`) | la UI exige `'ENTRENADOR'` en la lista para entrar al modo entrenador |

## 9. Cobertura explícita de todas las tablas del esquema

| Tabla/vista | Estado en esta tarea |
|---|---|
| `personal` | Reusada sin cambios (login entrenador) |
| `clientes` | Reusada + 4 columnas nuevas (`codigo_activacion`, `codigo_activacion_expira`, `intentos_fallidos`, `bloqueado_hasta`) — ver §5 |
| `membresias`, `registro_membresias` | Reusadas de solo lectura vía `v_membresias_vigentes` |
| `maquinas` | Reusada tal cual (reemplaza catálogo de ejercicios) |
| `asistencias` | Reusada; nuevo flujo de creación por QR (staff, desde el panel web) |
| `evaluaciones` | Reusada tal cual, con todos sus campos expuestos (**[v2]** antes faltaban 4) |
| `metas` | Reusada tal cual (sin `descripcion`); **[v2]** creación/edición pasa a ser de staff, no de cliente |
| `rutinas`, `rutina_ejercicios` | Reusadas tal cual; **[v2]** `dia` reinterpretado correctamente como día de rutina |
| `registros_cumplimiento` | Reusada tal cual (2 estados, sin autor) |
| `notificaciones` | Reusada tal cual; primer modelo Sequelize + primeras rutas API para esta tabla |
| `propuestas_rutina` | **[v2] Entra al alcance** — ver §7.9. Antes "fuera de alcance" en v1; se revierte esa decisión porque el propio documento del PG la trata como parte central del flujo del entrenador (Diagrama 12, RF-39 a RF-42) |
| `productos`, `ventas`, `detalle_ventas`, `jornadas_caja`, `movimientos_caja`, `pagos` | **Fuera de alcance** — caja/POS, sin pantalla móvil hoy ni pedida |
| `conversaciones`, `mensajes` | **Fuera de alcance** — bot de Telegram, feature aparte (RF-28 a RF-33) |
| `auditoria` | **Fuera de alcance** — solo lectura interna, sin pantalla |
| `v_jornada_resumen`, `v_resultado_mensual` | **Fuera de alcance** — reportes financieros de staff |

**Confirmado contra el esquema real:** `evaluaciones` no necesita el catálogo de tipos de medición que se descarta — sus columnas de medida y de contexto (`dias_disponibles`, `minutos_por_sesion`, `restricciones`, `enfoque`) son todas fijas en el esquema, no hay tabla intermedia que las liste dinámicamente.

## 10. Reglas de negocio que no se pueden romper **[v2, nuevo]**

RN-04 (asistencia con membresía vigente, dentro del límite y una por día; el QR delega en la misma lógica que el registro manual, §5.6/§7.4), RN-09 (consentimiento vigente para evaluar o proponer, §3/§6), RN-10 (una meta activa por medida, `uq_meta_activa`), RN-11 (la IA solo propone, nada llega al cliente sin revisión del entrenador, §6/§7.9), RN-12 (una rutina activa por cliente, `uq_rutina_activa`, archivar la anterior al asignar), RN-14 (alertas diarias del cron — no es parte de esta tarea, pero las notificaciones que genera sí se leen desde la app, §7.5) y RN-15 (Bs y `America/La_Paz` en todo cálculo de fechas, incluidos racha, `diasDelMes` y `fecha` de cumplimiento).

## 11. Discrepancias encontradas entre las tres fuentes

Ninguna cambia el diseño ya decidido; se anotan para que quede explícito por qué el spec no sigue al documento al pie de la letra en estos dos puntos (ya resueltos, no requieren tu respuesta):

1. **Activación de cuenta**: el PG (RF-02, Diagrama 14) describe "teléfono registrado y sin activar → crea contraseña", sin código. El spec usa un código de un solo uso (§5 punto 4) como endurecimiento de seguridad deliberado — verificado que `clientes` no tiene hoy ninguna columna para esto, así que es una migración nueva, no algo que el esquema ya previera.
2. **"Clientes asignados" (SF-01, RF-34)**: no existe `id_entrenador` en `clientes` (confirmado en el esquema) — un entrenador no "tiene" clientes fijos en la base. Se define operacionalmente como: clientes con al menos una evaluación o rutina hecha por ese entrenador (`evaluaciones.id_entrenador` / `rutinas.id_entrenador`), más búsqueda libre sobre `clientes activo=true` para poder empezar a atender a uno nuevo que todavía no tiene nada registrado.

No se encontraron discrepancias entre el esquema SQL real y el documento del PG en el resto de los puntos revisados (paleta de colores, tipos de notificación, campos de evaluación, reglas RN-04/09/10/11/12).

## 12. App Flutter: estructura de pantallas **[v2]**

Mismo tema que `arenagymapk`, confirmado también contra §3.4.6 del PG: acento índigo `#4F46E5` (hover `#4338CA`, suave `#EEF2FF`), fondo `#F8FAFC`, superficies blancas con borde `#E2E8F0`, texto `#0F172A` y `#64748B`, éxito `#059669` (fondo `#ECFDF5`), peligro `#DC2626` (hover `#B91C1C`, fondo `#FEF2F2`), advertencia `#D97706` (fondo `#FFFBEB`). Tipografías Manrope (encabezados) e Inter (cuerpo). Fechas en hora de Bolivia.

**Modo Cliente** (navegación inferior): Inicio (membresía + acceso rápido al QR) · Rutina · Progreso (evaluaciones y metas, solo lectura) · Avisos · Perfil. Pantallas extra: activar cuenta, consentimiento, QR de ingreso (se renueva antes de los 120 s), calendario de asistencias.

**Modo Entrenador** (navegación inferior): Clientes · Propuestas pendientes · Máquinas · Perfil. Ficha de cliente con pestañas: Resumen · Evaluaciones · Metas · Rutina · Cumplimiento. Flujos: nueva evaluación, editor de rutina manual, solicitar y revisar propuesta (con rúbrica), asignar.

No hay mockups de pantallas en el documento del PG (solo casos de uso y diagramas de actividad) — las pantallas se derivan de §6 y reutilizan widgets y estilo de `arenagymapk`.

Requisitos técnicos: `flutter create` limpio (no copiar la carpeta vieja); `API_BASE_URL` por `--dart-define` (no hardcodeado); token en `flutter_secure_storage`; permiso `INTERNET` en el `AndroidManifest.xml`; HTTPS en release; arranque en menos de 3 s con 4G (RNF-13); Android como mínimo, iOS si es posible (RF-52).

## 13. Cómo se construye, en orden

0. **Prerrequisitos de backend**: migración de las 4 columnas nuevas de `clientes`, código de activación visible en el dashboard web (ficha de cliente) + endpoint staff para regenerarlo, rama `/api/cliente/` en `proxy.ts`. (Los `exigirRol` de evaluaciones/metas/rutinas/cumplimiento ya incluyen `ENTRENADOR` — confirmado, nada que migrar ahí, ver §4.2.)
1. Activar cuenta + login cliente.
2. Consentimiento (aceptar y revocar).
3. Perfil + membresía vigente.
4. Asistencias (resumen) + QR (solo generar; el escaneo queda en el panel web, fuera de esta tarea).
5. Notificaciones.
6. Rutina activa + historial + cumplimiento.
7. Evaluaciones y metas (lectura, cliente).
8. Login de personal + modo Entrenador + clientes + ficha/resumen.
9. Entrenador: evaluaciones y metas (crear/editar).
10. Entrenador: asignar rutina manual (catálogo de máquinas + editor + notificación).
11. Entrenador: propuestas con IA (Gemini) + revisión con rúbrica + asignar.

Cada rebanada se prueba por `curl` antes de tocar Flutter. Criterios de aceptación por rebanada, además de que funcione:
- Pruebas negativas: token de cliente contra ruta de staff y al revés (401), id de otro cliente (404), `ENTRENADOR` contra caja o pagos (403), cliente sin consentimiento contra evaluación (422 con el mensaje del trigger).
- `flutter analyze` sin errores y la pantalla probada en emulador.
- Un commit por rebanada, con mensaje claro.

Si durante la construcción algo del esquema real no coincide con este documento (columnas, índices, roles), se detiene esa rebanada, se describe la discrepancia (sección 11) y se propone el ajuste en vez de inventar un comportamiento.

## 14. Qué queda a cargo de quien construya (sin volver a preguntar)

- Nombre exacto de las rutas internas de Flutter (`lib/screens/...`) y organización de carpetas — sigue la de `arenagymapk` salvo lo explícitamente excluido.
- Textos de error/copy en español — mismo tono que `arenagymapk`.
- Si el código de activación se muestra en una pantalla del dashboard web de staff o solo en la respuesta del `POST /api/clientes` — se agrega un campo de "código de activación" visible en la ficha de cliente del dashboard web (cambio mínimo), para poder probar el flujo manualmente.
- Si `GET /api/clientes`, `POST /api/evaluaciones`, `GET /api/maquinas` y `POST/PATCH /api/metas` ya aceptan exactamente lo que §7.10 asume, o necesitan completarse — se verifica contra el código real al empezar la rebanada 8/9, no se asume de antemano.
