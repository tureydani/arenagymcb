# Atención al Cliente por Telegram — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un bot de Telegram (Gemini, REST) responde información pública del gimnasio (planes, máquinas, productos) y deriva a Recepción cualquier otra cosa; Recepción atiende, responde y cierra esas conversaciones desde una pantalla nueva del dashboard.

**Architecture:** Capa DB (modelos Sequelize + funciones en `src/lib/db`) sobre las tablas ya migradas `conversaciones`/`mensajes`; un agente Gemini por REST (`fetch`, sin SDK) con 4 herramientas públicas + derivación; un webhook de Telegram que orquesta aviso → IA → derivación; APIs REST para la pantalla de Recepción; una pantalla de dashboard que reutiliza el patrón ya usado en Auditoría.

**Tech Stack:** Next.js 16 (route handlers), Sequelize + PostgreSQL, Gemini REST API (`generateContent`), Telegram Bot API, Vitest (TDD, pruebas de integración contra la base real de pruebas).

**Spec:** `docs/superpowers/specs/2026-12-10-atencion-cliente-telegram-design.md`

## Global Constraints

- El bot **nunca** vincula el chat a un cliente ni accede a datos personales (membresía, pagos, asistencias): toda pregunta personal se deriva.
- Ninguna respuesta del bot sale antes de que `conversaciones.aviso_aceptado_at` esté seteado para esa conversación.
- No se agrega la dependencia `@google/generative-ai`; Gemini se llama por REST con `fetch`, igual que `src/lib/gemini/proponerRutina.js`.
- `mensajes.fuente` solo se escribe cuando `emisor='BOT'` (`CHECK (fuente IS NULL OR emisor = 'BOT')`).
- `mensajes.tiempo_respuesta_ms` solo se calcula para `emisor='BOT'`; `NULL` en `CLIENTE`/`PERSONAL`.
- Tomar/responder/cerrar una conversación siempre vía `UPDATE ... WHERE` con el estado y (cuando aplica) `id_personal_atiende` esperados en la misma consulta — nunca "leer, decidir en JS, luego escribir" sin esa guarda.
- `telegram_update_id` deduplica reintentos de Telegram antes de procesar nada.
- El webhook siempre responde 200 a Telegram, incluso si algo internamente falla (igual que el proyecto viejo).
- Env vars nuevas: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (en `.env.local`, no se commitean valores).

## Review Focus

- Dos personas de Recepción presionan "tomar" casi al mismo tiempo sobre la misma conversación: solo una debe quedar asignada; la otra debe ver un error claro, no una segunda asignación silenciosa.
- Telegram reintenta la entrega del mismo mensaje (mismo `update_id`): no debe procesarse dos veces ni mandarse una respuesta duplicada.
- El cliente pregunta algo personal con rodeos ("¿cuánto me queda?", "¿ya pagué este mes?"): el agente debe derivar, no adivinar ni responder con información genérica que suene a dato personal.
- El cliente cierra la conversación y vuelve a escribir días después: debe abrirse una conversación nueva y volver a pedirse el aviso, no reusar `aviso_aceptado_at` de la anterior.
- Falla el envío a la API de Telegram (red, 4xx/5xx) al mandar la respuesta del bot o de Recepción: el mensaje debe quedar registrado con `entregado=false` y el webhook/API debe responder igual sin reventar (200 al webhook; sin 500 a Recepción si el mensaje sí se guardó).

---

## File Structure

```
scripts/migrations/2026-12-10-atencion-cliente-estados.sql   (ya existe)

src/lib/db/models/
  conversacion.js        (nuevo)
  mensaje.js             (nuevo)
  index.js               (modificar: registrar + asociaciones)

src/lib/db/
  listarConversaciones.js        (nuevo)
  tomarConversacion.js           (nuevo)
  devolverConversacionIA.js      (nuevo)
  cerrarConversacion.js          (nuevo)
  listarMensajesConversacion.js  (nuevo)
  responderConversacionPersonal.js (nuevo)

src/lib/auth/permisos.js   (modificar)

src/lib/telegram/client.js  (nuevo)

src/lib/gemini/atencionCliente/
  agent.js                (nuevo)
  tools/planes.js          (nuevo)
  tools/maquinas.js        (nuevo)
  tools/productos.js       (nuevo)
  tools/humano.js          (nuevo)
  tools/index.js           (nuevo)
  config/system.json       (nuevo)
  config/knowledge.json    (nuevo)
  config/rules.json        (nuevo)

src/app/api/telegram/webhook/route.js   (nuevo)

src/app/api/atencion-cliente/route.js                   (nuevo, GET)
src/app/api/atencion-cliente/[id]/tomar/route.js         (nuevo, POST)
src/app/api/atencion-cliente/[id]/devolver-ia/route.js   (nuevo, POST)
src/app/api/atencion-cliente/[id]/cerrar/route.js        (nuevo, POST)
src/app/api/atencion-cliente/[id]/mensajes/route.js      (nuevo, GET + POST)

src/app/dashboard/atencion-cliente/
  page.tsx                      (nuevo)
  AtencionClientePageClient.tsx (nuevo)

scripts/set-telegram-webhook.mjs  (nuevo)

tests/helpers/conversacion.ts   (nuevo: crear/limpiar conversaciones y mensajes de prueba)
tests/atencion-cliente.*.test.ts (nuevos, uno por capa; ver cada Task)
```

---

### Task 1: Modelos Sequelize y migración aplicada

**Files:**
- Modify: `src/lib/db/models/index.js`
- Create: `src/lib/db/models/conversacion.js`
- Create: `src/lib/db/models/mensaje.js`
- Test: `tests/atencion-cliente.modelos.test.ts`

**Interfaces:**
- Produces: `Conversacion` (tabla `conversaciones`, PK `id_conversacion`), campos: `canal, chat_id, estado, motivo_derivacion, fecha_derivacion, id_personal_atiende, fecha_inicio, fecha_ultimo_mensaje, fecha_toma, fecha_cierre, aviso_aceptado_at, aviso_version`.
- Produces: `Mensaje` (tabla `mensajes`, PK `id_mensaje`), campos: `id_conversacion, emisor, id_personal, contenido, telegram_update_id, entregado, fuente, tiempo_respuesta_ms, fecha_hora`.
- Produces en `models/index.js`: `Conversacion.hasMany(Mensaje, { foreignKey: 'id_conversacion', as: 'mensajes' })`, `Mensaje.belongsTo(Conversacion, { foreignKey: 'id_conversacion', as: 'conversacion' })`, `Mensaje.belongsTo(Personal, { foreignKey: 'id_personal', as: 'personal' })`, `Conversacion.belongsTo(Personal, { foreignKey: 'id_personal_atiende', as: 'personalAtiende' })`. Exportar `Conversacion, Mensaje` desde `models/index.js`.

- [ ] **Step 1: Confirmar que la migración `2026-12-10-atencion-cliente-estados.sql` ya está aplicada en la base usada por los tests** (`.env.test.local`/`.env.local`). Si no, aplicarla ahora (`psql` o el cliente que uses contra Supabase) antes de seguir — ningún test de este plan pasa sin ella.
- [ ] **Step 2: Escribir el test que falla** en `tests/atencion-cliente.modelos.test.ts`: crear una fila en `Conversacion` con `canal: 'TELEGRAM', chat_id: 999999001`, verificar que el `estado` por defecto sea `'IA_ACTIVA'`; crear un `Mensaje` asociado con `emisor: 'CLIENTE'` y verificar que `conversacion.getMensajes()` (o el include) lo devuelva. Limpiar ambas filas al final del test (`afterAll` o dentro del `it`).
- [ ] **Step 3: Correr el test y confirmar que falla** (los modelos no existen todavía).

Run: `npm test -- atencion-cliente.modelos`
Expected: FAIL (`Cannot find module '.../conversacion'`)

- [ ] **Step 4: Implementar `Conversacion` y `Mensaje`** en sus archivos, siguiendo exactamente el estilo de `src/lib/db/models/auditoria.js` (`Model`/`DataTypes`, `timestamps: false`, `tableName` explícito). Tipos: `chat_id: BIGINT`, `id_mensaje: BIGINT`, el resto `INTEGER`/`STRING`/`TEXT`/`BOOLEAN`/`DATE` según la columna.
- [ ] **Step 5: Registrar los modelos y asociaciones en `models/index.js`**, siguiendo el patrón `if (!X.associations.y) { ... }` ya usado ahí para que sea idempotente con Turbopack.
- [ ] **Step 6: Correr el test y confirmar que pasa.**

Run: `npm test -- atencion-cliente.modelos`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/lib/db/models/conversacion.js src/lib/db/models/mensaje.js src/lib/db/models/index.js tests/atencion-cliente.modelos.test.ts
git commit -m "feat: agregar modelos Conversacion y Mensaje"
```

---

### Task 2: Permisos y navegación

**Files:**
- Modify: `src/lib/auth/permisos.js`
- Test: `tests/permisos.atencion.test.ts` (si no existe un test de `permisos.js` ya cubriéndolo; si existe uno general, agregar los casos ahí en vez de crear archivo nuevo)

**Interfaces:**
- Produces: `PERMISOS.atencion = { ver: [ADMIN, RECEPCION], tomar: [ADMIN, RECEPCION], responder: [ADMIN, RECEPCION] }`.
- Produces: entrada `{ prefijo: '/dashboard/atencion-cliente', modulo: 'atencion' }` en `MODULO_POR_RUTA` (antes de `/dashboard/auditoria` o después, el orden entre prefijos no solapados no importa).
- Produces: en `SIDEBAR_POR_ROL[RECEPCION]`, grupo `'ATENCIÓN AL CLIENTE'`, se agrega `{ href: '/dashboard/atencion-cliente', label: 'Atención al cliente' }` como primer item del grupo.
- Produces: en `SIDEBAR_POR_ROL[ADMIN]`, grupo `'FINANZAS Y OPERACIONES'`, se agrega `{ href: '/dashboard/atencion-cliente', label: 'Atención al cliente' }` inmediatamente después de `'Auditoría'`.

- [ ] **Step 1: Escribir el test que falla**: `tienePermiso(['RECEPCION'], 'atencion', 'ver')` → `true`; `tienePermiso(['ENTRENADOR'], 'atencion', 'ver')` → `false`; `moduloDeRuta('/dashboard/atencion-cliente')` → `'atencion'`.
- [ ] **Step 2: Correr y confirmar que falla.**

Run: `npm test -- permisos`
Expected: FAIL

- [ ] **Step 3: Agregar `atencion` a `PERMISOS`, la entrada en `MODULO_POR_RUTA`, y los dos items de sidebar** descritos arriba.
- [ ] **Step 4: Correr y confirmar que pasa.**
- [ ] **Step 5: Commit**

```bash
git add src/lib/auth/permisos.js tests/permisos.atencion.test.ts
git commit -m "feat: agregar permisos y navegacion de atencion al cliente"
```

---

### Task 3: Capa DB — ciclo de vida de la conversación (tomar / devolver / cerrar / listar)

**Files:**
- Create: `src/lib/db/listarConversaciones.js`
- Create: `src/lib/db/tomarConversacion.js`
- Create: `src/lib/db/devolverConversacionIA.js`
- Create: `src/lib/db/cerrarConversacion.js`
- Create: `tests/helpers/conversacion.ts`
- Test: `tests/atencion-cliente.ciclo-vida.test.ts`

**Interfaces:**
- Consumes: `Conversacion`, `Mensaje` de `@/lib/db/models` (Task 1).
- Produces: `listarConversaciones({ estado, page, limit }) -> Promise<{ data: ConversacionRow[], total: number, page: number, limit: number }>` (mismo shape de paginación que `listarAuditoria`; sin `estado` lista todas, ordenadas por `fecha_ultimo_mensaje DESC`).
- Produces: `tomarConversacion(idConversacion: number, idPersonal: number) -> Promise<ConversacionRow | null>`. `UPDATE conversaciones SET estado='ATENDIDA_HUMANO', id_personal_atiende=:idPersonal, fecha_toma=now() WHERE id_conversacion=:id AND estado='PENDIENTE_RECEPCION' AND id_personal_atiende IS NULL RETURNING *`. `null` si no afectó ninguna fila (ya tomada, o no existe, o no estaba pendiente).
- Produces: `devolverConversacionIA(idConversacion: number, idPersonal: number) -> Promise<ConversacionRow | null>`. `UPDATE ... SET estado='IA_ACTIVA', id_personal_atiende=NULL WHERE id_conversacion=:id AND estado='ATENDIDA_HUMANO' AND id_personal_atiende=:idPersonal RETURNING *`. `null` si no coincide (no es suya, o no está en ese estado).
- Produces: `cerrarConversacion(idConversacion: number, idPersonal: number) -> Promise<ConversacionRow | null>`. Misma guarda que `devolverConversacionIA` pero `SET estado='CERRADA', fecha_cierre=now()`.
- Produces en `tests/helpers/conversacion.ts`: `crearConversacionDePrueba({ estado?, chatId?, idPersonalAtiende? }) -> Promise<ConversacionRow>` (chat_id autogenerado único si no se pasa, p. ej. `900000000 + Date.now() % 1000000`) y `limpiarConversacionesDePrueba() -> Promise<void>` (borra por los chat_id/ids creados en el test run).

- [ ] **Step 1: Escribir `tests/helpers/conversacion.ts`** con las dos funciones de arriba, siguiendo el estilo de `tests/helpers/producto.ts` (crear directo contra el modelo, guardar ids creados en un array módulo-local para que `limpiar...` los borre).
- [ ] **Step 2: Escribir los tests que fallan** en `tests/atencion-cliente.ciclo-vida.test.ts`:
  - `tomarConversacion` sobre una `PENDIENTE_RECEPCION` devuelve la fila con `estado='ATENDIDA_HUMANO'`, `id_personal_atiende` seteado y `fecha_toma` no nulo.
  - `tomarConversacion` llamado dos veces sobre la misma conversación (simulando la carrera: segunda llamada después de que la primera ya actualizó) devuelve `null` la segunda vez.
  - `tomarConversacion` sobre una conversación `IA_ACTIVA` devuelve `null` (no está pendiente).
  - `devolverConversacionIA` sobre una `ATENDIDA_HUMANO` propia la vuelve `IA_ACTIVA` con `id_personal_atiende=null`; llamado con otro `idPersonal` (no es quien la tomó) devuelve `null` y la fila no cambia.
  - `cerrarConversacion` sobre una `ATENDIDA_HUMANO` propia la vuelve `CERRADA` con `fecha_cierre` no nulo.
  - `listarConversaciones({ estado: 'PENDIENTE_RECEPCION' })` incluye solo las de ese estado.
- [ ] **Step 3: Correr y confirmar que fallan.**

Run: `npm test -- atencion-cliente.ciclo-vida`
Expected: FAIL (módulos no existen)

- [ ] **Step 4: Implementar las cuatro funciones.** Usar `sequelize.query` con `QueryTypes.SELECT` para los `UPDATE ... RETURNING *` (igual recurso que usa `listarAuditoria.js` para SQL crudo), y `Conversacion.findAndCountAll` con `include` de `Personal as personalAtiende` para `listarConversaciones`.
- [ ] **Step 5: Correr y confirmar que pasan.**
- [ ] **Step 6: Commit**

```bash
git add src/lib/db/listarConversaciones.js src/lib/db/tomarConversacion.js src/lib/db/devolverConversacionIA.js src/lib/db/cerrarConversacion.js tests/helpers/conversacion.ts tests/atencion-cliente.ciclo-vida.test.ts
git commit -m "feat: agregar ciclo de vida de conversaciones (tomar/devolver/cerrar/listar)"
```

---

### Task 4: Telegram client

**Files:**
- Create: `src/lib/telegram/client.js`
- Test: `tests/telegram-client.test.ts`

**Interfaces:**
- Produces: `enviarMensaje(chatId: number, texto: string) -> Promise<void>`. `POST {baseUrl}/sendMessage` con `{chat_id, text}`; lanza `Error` si `!res.ok` (igual que el proyecto viejo).
- Produces: `enviarAviso(chatId: number, texto: string, version: string) -> Promise<void>`. `POST {baseUrl}/sendMessage` con `{chat_id, text, reply_markup: { inline_keyboard: [[{ text: 'Acepto', callback_data: \`aviso_ok:${version}\` }]] }}`.
- Produces: `responderCallback(callbackQueryId: string) -> Promise<void>`. `POST {baseUrl}/answerCallbackQuery` con `{callback_query_id: callbackQueryId}` (quita el "cargando" del botón en el cliente de Telegram).
- Produce internamente (no exportado) el mismo `getBaseUrl()` que el proyecto viejo: lee `TELEGRAM_BOT_TOKEN`, lanza si falta.

- [ ] **Step 1: Escribir los tests que fallan**, mockeando `global.fetch` (`vi.stubGlobal('fetch', ...)`):
  - `enviarMensaje` llama a `fetch` con la URL y body esperados cuando `TELEGRAM_BOT_TOKEN` está seteado.
  - `enviarMensaje` lanza si `fetch` responde `ok: false`.
  - `enviarAviso` incluye el `inline_keyboard` con el `callback_data` exacto.
  - `responderCallback` llama a `answerCallbackQuery` con el id dado.
  - Las tres lanzan `'Falta la variable de entorno TELEGRAM_BOT_TOKEN'` si no está seteada.
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar `client.js`**, adaptando `enviarMensaje` del proyecto viejo tal cual, y agregando `enviarAviso`/`responderCallback` con el mismo estilo.
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/lib/telegram/client.js tests/telegram-client.test.ts
git commit -m "feat: agregar cliente de Telegram (mensajes, aviso, callback)"
```

---

### Task 5: Herramientas públicas del agente

**Files:**
- Create: `src/lib/gemini/atencionCliente/tools/planes.js`
- Create: `src/lib/gemini/atencionCliente/tools/maquinas.js`
- Create: `src/lib/gemini/atencionCliente/tools/productos.js`
- Create: `src/lib/gemini/atencionCliente/tools/humano.js`
- Create: `src/lib/gemini/atencionCliente/tools/index.js`
- Test: `tests/atencion-cliente.herramientas.test.ts`

**Interfaces:**
- Consumes: `Membresia, Maquina, Producto` de `@/lib/db/models`; `devolverConversacionIA`-style raw query para derivar (ver abajo).
- Produces: `consultarPlanes() -> Promise<{nombre, descripcion, duracion_dias, precio, limite_asistencias}[]>` — `Membresia.findAll({ where: { activo: true } })`, `precio` convertido a `Number`.
- Produces: `consultarMaquinas() -> Promise<{nombre, grupo_muscular, descripcion}[]>` — `Maquina.findAll({ where: { activo: true, operativa: true } })`.
- Produces: `consultarProductos() -> Promise<{nombre, precio, precio_mayoreo, cantidad_mayoreo}[]>` — `Producto.findAll({ where: { activo: true } })`, precios como `Number`.
- Produces: `derivarHumano(idConversacion: number, motivo: string) -> Promise<boolean>`. `UPDATE conversaciones SET estado='PENDIENTE_RECEPCION', motivo_derivacion=:motivo, fecha_derivacion=now(), id_personal_atiende=NULL WHERE id_conversacion=:id AND estado='IA_ACTIVA'`. Devuelve `true` si afectó una fila, `false` si no (ya no estaba `IA_ACTIVA`, p. ej. alguien ya la tomó).
- Produces: `declaraciones` (array, formato "function calling" de Gemini: `{name, description, parameters}`) con las 4 herramientas: `consultar_planes`, `consultar_maquinas`, `consultar_productos`, `derivar_humano` (`derivar_humano` recibe `{ motivo: string }` como parámetro del modelo).
- Produces: `ejecutarHerramienta(nombre: string, args: Record<string, unknown>, contexto: { idConversacion: number }) -> Promise<unknown>`, dispatcher por `switch` que llama a la función correspondiente e inyecta `contexto.idConversacion` donde haga falta (igual patrón que `tools/index.js` del proyecto viejo, sin los casos de cliente/membresía personal).

- [ ] **Step 1: Escribir los tests que fallan**:
  - `consultarPlanes()` devuelve solo membresías `activo=true` (usar `tests/helpers/` existente o crear una membresía de prueba inactiva y una activa, confirmar que solo la activa aparece).
  - `consultarMaquinas()` excluye `operativa=false`.
  - `consultarProductos()` excluye `activo=false`.
  - `derivarHumano` sobre una conversación `IA_ACTIVA` (usar `crearConversacionDePrueba` de Task 3) la deja `PENDIENTE_RECEPCION` con `motivo_derivacion` y `fecha_derivacion` seteados, y devuelve `true`.
  - `derivarHumano` sobre una conversación que ya no está `IA_ACTIVA` (p. ej. `ATENDIDA_HUMANO`) no la modifica y devuelve `false`.
  - `ejecutarHerramienta('derivar_humano', { motivo: 'quiere hablar con alguien' }, { idConversacion })` delega correctamente (mismo resultado que llamar `derivarHumano` directo).
  - `ejecutarHerramienta('no_existe', {}, {})` devuelve `{ error: 'herramienta_desconocida: no_existe' }` (no lanza).
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar los 4 archivos de herramientas y `tools/index.js`.**
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/lib/gemini/atencionCliente/tools tests/atencion-cliente.herramientas.test.ts
git commit -m "feat: agregar herramientas publicas del agente de atencion al cliente"
```

---

### Task 6: Agente (loop REST + modo determinístico de test) y configuración

**Files:**
- Create: `src/lib/gemini/atencionCliente/agent.js`
- Create: `src/lib/gemini/atencionCliente/config/system.json`
- Create: `src/lib/gemini/atencionCliente/config/knowledge.json`
- Create: `src/lib/gemini/atencionCliente/config/rules.json`
- Test: `tests/atencion-cliente.agente.test.ts`

**Interfaces:**
- Consumes: `declaraciones, ejecutarHerramienta` de `./tools` (Task 5).
- Produces: `procesarMensaje({ idConversacion, historial, mensaje }) -> Promise<{ respuesta: string, derivadoHumano: boolean }>`. `historial`: array de `{ emisor: 'CLIENTE'|'BOT', contenido: string }`, más antiguos primero (igual forma que el proyecto viejo, sin `PERSONAL`).
- Produce el contenido exacto de los 3 JSON de config (abajo).

**Contenido exacto de `config/system.json`:**
```json
{
  "nombre": "Arena Gym Assistant",
  "rol": "Asistente virtual de atencion al cliente de Arena Gym",
  "idioma": "es",
  "ubicacion": "Cochabamba, Bolivia",
  "tono": ["amable", "cercano", "claro", "profesional"],
  "comportamiento": {
    "usar_emojis": true,
    "respuestas_cortas": true,
    "evitar_lenguaje_tecnico": true
  }
}
```

**Contenido de `config/knowledge.json`** (el builder completa horarios/ubicación reales si los tiene; si no, deja los valores de ejemplo marcados y el solicitante los ajusta después — no es lógica, es copy):
```json
{
  "horarios": "Lunes a sabado, 6:00 a 22:00",
  "ubicacion": "Cochabamba, Bolivia",
  "aviso": {
    "version": "1.0",
    "texto": "Antes de continuar: este chat usa un asistente automatico (IA) para responder preguntas generales sobre Arena Gym (planes, maquinas, productos). No accede a tus datos personales ni a tu cuenta. Si necesitas algo sobre tu membresia, pagos o asistencias, te conectamos directo con el personal de recepcion. Presiona \"Acepto\" para continuar."
  }
}
```

**Contenido de `config/rules.json`:**
```json
{
  "reglas": [
    "Nunca inventar precios, horarios o datos de catalogo: usar siempre la herramienta correspondiente para consultar la base de datos real.",
    "Nunca intentar responder nada sobre la cuenta, membresia, pagos o asistencias del cliente: eso siempre se deriva con la herramienta de derivacion, aunque el cliente insista o lo pida con rodeos.",
    "Si el cliente pide hablar con una persona, con recepcion o un administrador, usar la herramienta de derivacion y avisar que alguien del staff continuara la conversacion.",
    "No prometer una accion (como derivar) sin llamar de inmediato a la herramienta correspondiente en ese mismo turno.",
    "Mantener las respuestas breves, claras y en espanol boliviano, evitando tecnicismos."
  ]
}
```

- [ ] **Step 1: Escribir los tests que fallan** en `tests/atencion-cliente.agente.test.ts` (corren con `NODE_ENV=test`, sin red):
  - Mensaje que contiene "plan" o "precio" → `procesarMensaje` llama a `consultarPlanes` (se puede verificar indirectamente: la conversación de prueba debe seguir `IA_ACTIVA` y `derivadoHumano` debe ser `false`).
  - Mensaje que contiene "hablar con alguien" o "persona" → `derivadoHumano: true`, y la conversación de prueba queda `PENDIENTE_RECEPCION` (verificar con `Conversacion.findByPk`).
  - Mensaje que contiene "membresia", "pago" o "asistencia" → también deriva (`derivadoHumano: true`), sin necesidad de pedir ningún dato: es la regla de "nunca responder lo personal".
  - Mensaje genérico no reconocido → `respuesta` no vacía, `derivadoHumano: false`, conversación sigue `IA_ACTIVA`.
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar `agent.js`** con dos caminos, igual división que `proponerRutina.js`:
  - **Modo test** (`process.env.NODE_ENV === 'test'`): sin llamar a Gemini. Detectar por palabras clave en `mensaje.toLowerCase()` (orden de prioridad: primero palabras de datos personales/derivación → llama `ejecutarHerramienta('derivar_humano', ...)` vía el contexto; si no, si contiene "plan"/"precio" → llama `consultar_planes` y arma una respuesta de texto con esos datos; si no, si contiene "maquina" → `consultar_maquinas`; si no, si contiene "producto" → `consultar_productos`; si ninguna, responde un texto genérico). Esto es deliberadamente simple: solo necesita ser determinístico para los tests, no imitar a Gemini.
  - **Modo real**: construye `systemInstruction` igual que `construirInstruccionSistema()` del proyecto viejo (usa `system.json`/`knowledge.json`/`rules.json`), llama `POST https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL||'gemini-2.5-flash'}:generateContent?key={GEMINI_API_KEY}` con `contents` (historial mapeado `CLIENTE→user`, `BOT→model`, más el mensaje nuevo) y `tools: [{ functionDeclarations: declaraciones }]`; si la respuesta trae `functionCall`, ejecuta la herramienta, agrega el turno del modelo y un turno con `functionResponse` a `contents`, y repite hasta 4 pasos o hasta que no haya más `functionCall`. **Antes de dar por buena esta rama en producción, hace falta una prueba manual contra la API real** (Task 10 incluye ese paso) porque el formato exacto de los turnos de function-calling por REST no lo valida la suite automatizada.
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/lib/gemini/atencionCliente/agent.js src/lib/gemini/atencionCliente/config tests/atencion-cliente.agente.test.ts
git commit -m "feat: agregar agente de atencion al cliente (REST + modo test)"
```

---

### Task 7: Webhook de Telegram

**Files:**
- Create: `src/app/api/telegram/webhook/route.js`
- Test: `tests/atencion-cliente.webhook.test.ts`

**Interfaces:**
- Consumes: `Conversacion, Mensaje` (Task 1); `enviarMensaje, enviarAviso, responderCallback` (Task 4); `procesarMensaje` (Task 6); `knowledge.json` (texto/versión del aviso).
- Produces: `POST` handler en la ruta, sin autenticación de personal (protegido solo por `TELEGRAM_WEBHOOK_SECRET` si está seteado, igual chequeo que el proyecto viejo). Siempre responde `NextResponse.json({ ok: true })` con status 200, salvo el 401 de secreto inválido.

- [ ] **Step 1: Escribir los tests que fallan**, construyendo `Request` con bodies de Telegram simulados (`{ update_id, message: { chat: { id }, text } }` / `{ update_id, callback_query: { id, data, message: { chat: { id } } } }`):
  - Primer mensaje de un chat nuevo: se crea una `Conversacion` `IA_ACTIVA` con `aviso_aceptado_at IS NULL`; el webhook llama `enviarAviso` (verificar con `fetch` mockeado) y **no** llama a `procesarMensaje`.
  - Segundo mensaje del mismo chat, aviso todavía no aceptado: vuelve a mandar el aviso, sigue sin llamar a `procesarMensaje`.
  - `callback_query` con `data: 'aviso_ok:1.0'` para ese chat: deja `aviso_aceptado_at` seteado y `aviso_version='1.0'` en la conversación, llama `responderCallback`.
  - Mensaje después de aceptado, texto público ("¿qué planes tienen?"): crea el `Mensaje` `CLIENTE`, llama `procesarMensaje`, guarda el `Mensaje` `BOT` con `fuente='IA'` y `tiempo_respuesta_ms` no nulo, y llama `enviarMensaje`.
  - Mensaje con `update_id` repetido: la segunda llamada no crea un segundo `Mensaje` `CLIENTE` (verificar `Mensaje.count`).
  - Mensaje personal ("¿cuánto me falta de mi membresía?"): la conversación queda `PENDIENTE_RECEPCION`, y el mensaje de respuesta al cliente avisa que un encargado va a continuar (no se asume el texto literal, solo que `enviarMensaje` fue llamado y el estado cambió).
  - Mensaje sobre una conversación que ya está `ATENDIDA_HUMANO` o `PENDIENTE_RECEPCION`: se guarda el `Mensaje` `CLIENTE` pero no se llama a `procesarMensaje` ni a `enviarMensaje` (la está viendo o va a ver una persona).
  - Si `enviarMensaje` lanza (mock que rechaza): el mensaje `BOT` queda `entregado=false`, y el endpoint igual responde `{ ok: true }` con status 200 (no 500).
  - Mensaje de un chat cuya única conversación previa está `CERRADA`: se crea una `Conversacion` **nueva** (`uq_conv_abierta` lo permite porque la cerrada no cuenta), con `aviso_aceptado_at IS NULL`; el webhook manda el aviso de nuevo y no reutiliza la aceptación de la conversación cerrada.
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar el handler**, con la lógica descrita en la sección "Lo decidido" del diseño: dedupe por `telegram_update_id`, gate del aviso, re-chequeo de `estado` justo antes de llamar a Gemini y justo antes de mandar la respuesta, y `catch` que deriva con `motivo_derivacion='error_ia'` si `procesarMensaje` lanza.
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/app/api/telegram/webhook/route.js tests/atencion-cliente.webhook.test.ts
git commit -m "feat: agregar webhook de Telegram para atencion al cliente"
```

---

### Task 8: Respuesta manual de Recepción (capa DB + API)

**Files:**
- Create: `src/lib/db/listarMensajesConversacion.js`
- Create: `src/lib/db/responderConversacionPersonal.js`
- Create: `src/app/api/atencion-cliente/[id]/mensajes/route.js`
- Test: `tests/atencion-cliente.responder.test.ts`

**Interfaces:**
- Consumes: `enviarMensaje` (Task 4); `Conversacion, Mensaje` (Task 1); `verificarAuthPersonal, exigirPermiso` de `@/lib/auth/personalAuth`.
- Produces: `listarMensajesConversacion(idConversacion: number) -> Promise<MensajeRow[]>` ordenados por `fecha_hora ASC`.
- Produces: `responderConversacionPersonal({ idConversacion, idPersonal, contenido }) -> Promise<{ ok: true, mensaje: MensajeRow } | { ok: false, motivo: 'no_asignada' }>`. Verifica `Conversacion` con `estado='ATENDIDA_HUMANO' AND id_personal_atiende=idPersonal` (si no, `{ ok: false, motivo: 'no_asignada' }`, sin crear nada); crea `Mensaje` `emisor='PERSONAL', id_personal, contenido, entregado=false`; intenta `enviarMensaje(chat_id, contenido)`; si tiene éxito, `UPDATE mensajes SET entregado=true` y `UPDATE conversaciones SET fecha_ultimo_mensaje=now()`; si falla, deja `entregado=false` (no lanza: el mensaje ya quedó guardado, que es lo que importa para la UI).
- Produces: `GET /api/atencion-cliente/[id]/mensajes` → `exigirPermiso('atencion','ver')`, devuelve `{ data: MensajeRow[] }`. `POST` mismo path, body `{ contenido: string }` → `exigirPermiso('atencion','responder')`, llama `responderConversacionPersonal`; `{ ok:false }` → 409 `{ error: 'La conversacion no esta asignada a este usuario' }`; éxito → 201 con el mensaje creado.

- [ ] **Step 1: Escribir los tests que fallan** (capa DB primero, API después):
  - `listarMensajesConversacion` devuelve los mensajes de una conversación de prueba, en orden cronológico.
  - `responderConversacionPersonal` sobre una conversación `ATENDIDA_HUMANO` propia crea el mensaje, llama `enviarMensaje` (mock), y marca `entregado=true`.
  - `responderConversacionPersonal` con `idPersonal` distinto al `id_personal_atiende` devuelve `{ ok:false, motivo:'no_asignada' }` y no crea ningún mensaje.
  - `responderConversacionPersonal` cuando `enviarMensaje` lanza: el mensaje queda creado con `entregado=false`, la función no lanza.
  - `POST /api/atencion-cliente/[id]/mensajes` con un token `ENTRENADOR` → 403.
  - `POST` con un token `RECEPCION` que no tomó la conversación → 409.
  - `POST` con el `RECEPCION` que sí la tomó → 201, y `GET` después la lista con ese mensaje.
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar las dos funciones DB y la ruta.**
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/lib/db/listarMensajesConversacion.js src/lib/db/responderConversacionPersonal.js src/app/api/atencion-cliente/[id]/mensajes/route.js tests/atencion-cliente.responder.test.ts
git commit -m "feat: agregar respuesta manual de recepcion a conversaciones"
```

---

### Task 9: APIs de listado, tomar, devolver y cerrar

**Files:**
- Create: `src/app/api/atencion-cliente/route.js`
- Create: `src/app/api/atencion-cliente/[id]/tomar/route.js`
- Create: `src/app/api/atencion-cliente/[id]/devolver-ia/route.js`
- Create: `src/app/api/atencion-cliente/[id]/cerrar/route.js`
- Test: `tests/atencion-cliente.api.test.ts`

**Interfaces:**
- Consumes: `listarConversaciones, tomarConversacion, devolverConversacionIA, cerrarConversacion` (Task 3); `verificarAuthPersonal, exigirPermiso`.
- Produces: `GET /api/atencion-cliente?estado=&page=&limit=` → `exigirPermiso('atencion','ver')`, devuelve el resultado de `listarConversaciones` tal cual.
- Produces: `POST /api/atencion-cliente/[id]/tomar` → `exigirPermiso('atencion','tomar')`, usa `payload.id_personal` del token; `null` → 409 `{ error: 'Ya fue tomada por otro miembro del personal' }`; éxito → 200 con la fila.
- Produces: `POST /api/atencion-cliente/[id]/devolver-ia` y `.../cerrar` → `exigirPermiso('atencion','responder')`, mismo manejo de `null` → 409 `{ error: 'No esta asignada a este usuario' }`.

- [ ] **Step 1: Escribir los tests que fallan**:
  - `GET` sin token → 401/403 (según lo que ya devuelva `verificarAuthPersonal`/`exigirPermiso` para esos casos, igual que en `auditoria.test.ts`).
  - `GET` con `ENTRENADOR` → 403.
  - `GET ?estado=PENDIENTE_RECEPCION` con `RECEPCION` → 200, solo esas.
  - `POST tomar` dos veces sobre la misma conversación con dos tokens `RECEPCION` distintos: la primera 200, la segunda 409.
  - `POST devolver-ia` por quien no la tomó → 409; por quien la tomó → 200 y queda `IA_ACTIVA`.
  - `POST cerrar` por quien la tomó → 200 y queda `CERRADA`.
- [ ] **Step 2: Correr y confirmar que fallan.**
- [ ] **Step 3: Implementar las 4 rutas**, mismo patrón que `src/app/api/auditoria/route.js`.
- [ ] **Step 4: Correr y confirmar que pasan.**
- [ ] **Step 5: Commit**

```bash
git add src/app/api/atencion-cliente tests/atencion-cliente.api.test.ts
git commit -m "feat: agregar APIs de listado, toma, devolucion y cierre de conversaciones"
```

---

### Task 10: Pantalla de dashboard

**Files:**
- Create: `src/app/dashboard/atencion-cliente/page.tsx`
- Create: `src/app/dashboard/atencion-cliente/AtencionClientePageClient.tsx`

**Interfaces:**
- Consumes: `GET /api/atencion-cliente`, `GET/POST /api/atencion-cliente/[id]/mensajes`, `POST .../tomar`, `POST .../devolver-ia`, `POST .../cerrar` (Tasks 8–9).
- No produce interfaces nuevas para otras tasks (es la hoja final del árbol).

- [ ] **Step 1: `page.tsx`** — server component mínimo, igual forma que `src/app/dashboard/auditoria/page.tsx` (lee el guard de rol vía `DashboardShell`/middleware existente, renderiza `AtencionClientePageClient`).
- [ ] **Step 2: `AtencionClientePageClient.tsx`** — client component con:
  - Lista de conversaciones (`fetch` a `GET /api/atencion-cliente`), con un selector de estado (`PENDIENTE_RECEPCION` por defecto) y refetch cada 15s (`setInterval`; no hay notificaciones push, es non-goal del diseño).
  - Al hacer click en una `PENDIENTE_RECEPCION`: botón "Tomar" → `POST .../tomar`; si 409, mostrar que ya la tomó otra persona y refrescar la lista.
  - Panel de chat para una conversación `ATENDIDA_HUMANO` propia: historial (`GET .../mensajes`), input + botón "Enviar" (`POST .../mensajes`), botón "Devolver a la IA" (`POST .../devolver-ia`) y botón "Cerrar" (`POST .../cerrar`).
  - Mensajes con `entregado=false` se muestran con una marca visual ("no entregado"), sin reintento automático (non-goal).
- [ ] **Step 3: Probar manualmente en el navegador** (`npm run dev`, loguearse como RECEPCION y como ADMIN): tomar una conversación de prueba creada a mano en la base, responder, devolver a IA, cerrar. Confirmar que ENTRENADOR no ve el ítem en el sidebar ni puede entrar a la ruta.
- [ ] **Step 4: Commit**

```bash
git add src/app/dashboard/atencion-cliente
git commit -m "feat: agregar pantalla de atencion al cliente al dashboard"
```

---

### Task 11: Script de webhook, variables de entorno y verificación manual end-to-end

**Files:**
- Create: `scripts/set-telegram-webhook.mjs`
- Modify: `.env.local` (agregar `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` — valores reales, no se commitea este archivo)

**Interfaces:**
- No produce interfaces de código; es el paso que conecta todo con el bot real de Telegram.

- [ ] **Step 1: Adaptar `scripts/set-telegram-webhook.mjs`** del proyecto viejo (`Gimnasio/frontend-gym/scripts/set-telegram-webhook.js`), ajustando la ruta del webhook a `/api/telegram/webhook` (ya es la misma) y el loader de `.env.local` igual que el original (sin agregar `dotenv`).
- [ ] **Step 2: Agregar `TELEGRAM_BOT_TOKEN` y `TELEGRAM_WEBHOOK_SECRET` a `.env.local`**, reusando el mismo bot/token que ya usa el proyecto viejo (decisión ya tomada con el usuario).
- [ ] **Step 3: Desplegar o exponer el entorno de desarrollo** (Vercel preview, o un túnel como el que ya use el proyecto para esto) y correr `node scripts/set-telegram-webhook.mjs https://<tu-url>` para apuntar el bot a Arena Gym.
- [ ] **Step 4: Verificación manual real** (no automatizable, valida lo que Task 6 dejó pendiente sobre el formato exacto de function-calling por REST): desde Telegram, hablar con el bot —
  - Confirmar que el primer mensaje manda el aviso con botón, y que nada responde hasta presionarlo.
  - Preguntar por planes/máquinas/productos y confirmar que la respuesta usa datos reales de la base (no inventados).
  - Pedir hablar con una persona y confirmar que aparece en `/dashboard/atencion-cliente` como `PENDIENTE_RECEPCION`.
  - Tomarla, responder desde el dashboard, confirmar que llega al chat de Telegram.
  - Cerrarla y volver a escribir desde el mismo chat: confirmar que se crea una conversación nueva y se vuelve a pedir el aviso.
- [ ] **Step 5: Commit**

```bash
git add scripts/set-telegram-webhook.mjs
git commit -m "feat: agregar script para configurar el webhook de Telegram"
```

---

## Self-Review

**Cobertura del spec:** Aviso obligatorio (Task 7), solo info pública + derivación de lo personal (Tasks 5–7), 4 estados y toma atómica (Tasks 3, 9), responder/devolver/cerrar con guardas (Tasks 3, 8, 9), dedupe por `telegram_update_id` (Task 7), `entregado`/`tiempo_respuesta_ms`/`fuente` (Tasks 7–8), pantalla de Recepción con sidebar para ADMIN/RECEPCION (Tasks 2, 10), REST en vez de SDK (Task 6), script de webhook (Task 11). No encontré un requisito del diseño sin task.

**Consistencia de tipos:** `idConversacion`/`idPersonal` como `number` en todas las interfaces entre tasks; `ConversacionRow`/`MensajeRow` se usan como alias informal del resultado de Sequelize, no un tipo que se necesite declarar aparte. `declaraciones`/`ejecutarHerramienta` de Task 5 son exactamente los nombres que consume Task 6; `procesarMensaje` de Task 6 es el nombre exacto que consume Task 7; las cuatro funciones DB de Task 3 son los nombres exactos que consumen Tasks 8–9.

**Review Focus:** las 5 situaciones quedaron con test propio: la carrera de "tomar" (Task 3, test 2), el reintento duplicado de Telegram (Task 7, test de `update_id` repetido), la pregunta personal camuflada (Task 6 test de "membresia/pago/asistencia"; Task 7 test de derivación), la conversación cerrada que reabre (Task 7, test de chat con conversación previa `CERRADA`), y la falla de envío a Telegram (Task 7 test de `enviarMensaje` que lanza, y Task 8 test equivalente para la respuesta manual).
