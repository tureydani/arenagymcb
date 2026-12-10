# Atención al Cliente por Telegram (IA + derivación a Recepción) — diseño

## Intención y por qué

El esquema (`arena_gym_schema.sql`, sección 7 "ATENCION AL CLIENTE") ya
tiene las tablas `conversaciones` y `mensajes` diseñadas, pero no existe
código: ni modelos Sequelize, ni rutas `/api`, ni pantalla de dashboard.

Existe un proyecto hermano (`Gimnasio/frontend-gym`, carpeta
`C:\Users\Daniel\Desktop\AREAGYMULTVER\Gimnasio`) con esta misma función
ya construida y en uso: un bot de Telegram que responde con Gemini
(function calling) y que deriva a un humano cuando corresponde. El
objetivo es portar esa lógica a Arena Gym, adaptada a las tablas y
convenciones ya definidas aquí (`clientes`/`personal`, enums en
mayúsculas, RBAC por `permisos.js`), y añadir una pantalla en el
dashboard (grupo "ATENCIÓN AL CLIENTE" del sidebar de RECEPCION, que ya
existe) para que Recepción atienda las conversaciones derivadas.

A diferencia del proyecto viejo, acá el esquema deja escrito como
principio de diseño: *"El chatbot NO se vincula a clientes (no accede a
datos personales)"*. Por eso esta versión **no** porta la vinculación
por teléfono ni las consultas de membresía/pagos/asistencias del
proyecto viejo: el bot solo contesta información pública (planes,
máquinas, productos, horarios) y deriva a Recepción cualquier otra cosa.

Se reutiliza el mismo bot de Telegram (mismo `TELEGRAM_BOT_TOKEN`) que
ya usa el proyecto viejo, repuntando su webhook a Arena Gym, y la
`GEMINI_API_KEY` que ya está configurada en `.env.local`.

Durante el diseño, quien ya trabajó el modelo de datos de esta función
mandó una migración (`scripts/migrations/2026-12-10-atencion-cliente-estados.sql`,
ya guardada) que reemplaza los 3 estados originales (`ACTIVA`,
`ESPERANDO_PERSONAL`, `CERRADA`) por 4 (`IA_ACTIVA`,
`PENDIENTE_RECEPCION`, `ATENDIDA_HUMANO`, `CERRADA`), agrega
`fecha_toma`/`fecha_cierre` para supervisión, y un aviso
(`aviso_aceptado_at`/`aviso_version`) que el cliente debe aceptar antes
de que el bot le responda nada. Este diseño ya asume esa migración
aplicada, no la de 3 estados que tenía el esquema original.

## Goals

- **Aviso obligatorio primero**: en toda conversación nueva (o
  reabierta tras un cierre), antes de responder cualquier cosa —
  incluso info pública— el bot manda el aviso vigente
  (`knowledge.json` define el texto y la versión actual) con un botón
  inline de Telegram "Acepto". Hasta que el cliente lo presione
  (`callback_query`), el bot solo repite el aviso ante cualquier
  mensaje que llegue; no llama a Gemini. Al aceptar, se guarda
  `aviso_aceptado_at = now()` y `aviso_version` con la versión mostrada.
- Una vez aceptado el aviso, el cliente escribe al bot y:
  - Si pregunta algo público (planes/precios, máquinas, productos,
    horarios), el agente responde directo usando las herramientas que
    consultan la BD real.
  - Si pregunta algo personal (su membresía, sus pagos, su asistencia,
    datos de su cuenta) o pide hablar con alguien, el agente deriva la
    conversación (`PENDIENTE_RECEPCION`, `fecha_derivacion = now()`,
    `motivo_derivacion` con el motivo) sin intentar responder eso.
- Recepción ve, en `/dashboard/atencion-cliente`, las conversaciones en
  `PENDIENTE_RECEPCION`. Al abrir una, la **toma** con un `UPDATE
  ... WHERE estado='PENDIENTE_RECEPCION' AND id_personal_atiende IS
  NULL` (atómico: si dos recepcionistas la abren a la vez, solo una
  gana la carrera); eso la pasa a `ATENDIDA_HUMANO` con
  `id_personal_atiende` y `fecha_toma`. Solo quien la tomó puede
  responder o cerrarla.
- Desde `ATENDIDA_HUMANO`, Recepción puede:
  - Responder (mensaje `emisor='PERSONAL'`, enviado por Telegram).
  - **Devolverla a la IA** (`estado='IA_ACTIVA'`, `id_personal_atiende
    = NULL`): el bot vuelve a responder preguntas públicas; si el
    cliente insiste en algo personal, se deriva otra vez
    (`PENDIENTE_RECEPCION` con `fecha_derivacion` nueva y
    `id_personal_atiende = NULL`, como exige la migración).
  - Cerrarla (`estado='CERRADA'`, `fecha_cierre = now()`). Si el
    cliente vuelve a escribir después, se crea una conversación nueva
    (fila nueva: `uq_conv_abierta` solo exige unicidad entre las no
    cerradas) y debe aceptar el aviso de nuevo.
- ADMIN tiene el mismo acceso que RECEPCION (igual que en Auditoría).
- `tiempo_respuesta_ms` y `fuente='IA'` quedan poblados en cada mensaje
  del bot (ver Lo decidido sobre a qué filas aplica).
- Reintentos de Telegram no duplican mensajes (`telegram_update_id`
  único).

## Non-goals

- Vinculación de cuenta y cualquier consulta de datos personales desde
  el bot (membresía, pagos, asistencias, perfil): por la regla de
  diseño del esquema, quedan explícitamente fuera, no solo diferidas.
  Si el cliente lo pide, se deriva.
- `fuente='MENU'` (respuesta de un menú fijo cuando falla Gemini o como
  modo degradado): el enum ya lo contempla pero no se construye ese
  camino en esta entrega; si Gemini falla, se deriva (ver Constraints).
- Canal WhatsApp: el CHECK de `canal` ya dice "ampliación futura"; esta
  entrega es solo `TELEGRAM`.
- Reintento automático o alerta cuando falla el envío a la API de
  Telegram (ver Lo decidido): se deja visible, no se automatiza.
- Reportes o paneles de analítica sobre conversaciones (FAQs más
  frecuentes, tiempos promedio). Los datos quedan en la tabla para eso
  después.
- Notificaciones push/email a Recepción cuando llega una derivación;
  por ahora se revisa entrando a la pantalla (igual que Auditoría no
  notifica).

## Anti-goals

- Que el agente invente precios, horarios o datos de catálogo que no
  salgan de una "herramienta" que consulta la BD real.
- Que el modelo reciba `id_conversacion` como parámetro manipulable:
  ese valor lo inyecta el servidor desde la sesión, nunca el cliente de
  Telegram ni el propio modelo.
- Que el bot responda algo personal "para ser amable" aunque el cliente
  insista o lo pida con rodeos: cualquier pregunta sobre su cuenta se
  deriva, sin excepción, sin intentar adivinar si es información
  "inofensiva".
- Que dos personas de Recepción atiendan la misma conversación a la
  vez, o que alguien responda sin haberla tomado primero (lo impide el
  `UPDATE` atómico con `WHERE`, no una validación solo en el cliente).
- Que el bot conteste algo antes de que el cliente acepte el aviso
  vigente, sin excepción (ni siquiera "¿a qué hora abren?").

## Constraints

- Las reglas de Gemini del proyecto viejo (nunca inventar datos,
  ejecutar la herramienta en el mismo turno en que se promete, derivar
  si el cliente lo pide) se portan, quitando todo lo relacionado a
  vincular cuenta/datos personales; son contenido de `config/rules.json`
  y `config/system.json`, no lógica que haya que re-decidir.
- No hay dependencia `@google/generative-ai` instalada en este proyecto
  (el único uso actual de Gemini, `src/lib/gemini/proponerRutina.js`,
  llama a la API REST con `fetch`, sin SDK, por RNF-17 de una sola
  llamada por solicitud). Ver Approaches.
- Si Gemini falla (error de red, 5xx, JSON inválido) a mitad de una
  conversación, no hay "menú" de respaldo (non-goal): se deriva a
  `PENDIENTE_RECEPCION` con `motivo_derivacion = 'error_ia'` y se avisa
  al cliente que un encargado va a responder, para no dejarlo sin
  respuesta.
- El webhook debe manejar dos tipos de `update` de Telegram: mensajes
  de texto (`update.message`) como hoy, y `update.callback_query` (el
  botón "Acepto" del aviso) — el proyecto viejo solo manejaba mensajes.
- `mensajes.fuente` ahora tiene `CHECK (fuente IS NULL OR emisor =
  'BOT')` (de la migración): nunca escribir `fuente` en filas
  `CLIENTE`/`PERSONAL`.

## Approaches

Se evaluaron dos formas de llamar a Gemini con function calling:

1. **SDK `@google/generative-ai`** (lo que usa el proyecto viejo): da
   `model.startChat()` y maneja el loop de function-calling por su
   cuenta. Menos código propio, pero agrega una dependencia nueva que
   hoy no existe en el proyecto, y rompe la convención actual de
   "Gemini se llama por REST con `fetch`".
2. **REST directo con `fetch`** (como ya hace `proponerRutina.js`),
   reimplementando a mano el loop de turnos: mandar `contents` +
   `tools.functionDeclarations`, leer `functionCall`, ejecutar la
   herramienta, volver a mandar como `functionResponse`, repetir hasta
   que no haya más llamadas o se llegue al máximo de pasos.

**Elegido: REST directo (opción 2)**, por consistencia con el único
otro uso de Gemini en este repo y para no sumar una dependencia nueva
solo para esto — decisión de "cómo"; el resultado para el cliente de
Telegram es idéntico en ambos casos.

## Lo decidido (mis llamadas sobre "cómo")

- **Modelos Sequelize nuevos**: `src/lib/db/models/conversacion.js`,
  `mensaje.js`, con las columnas de la migración de estados
  (`fecha_toma`, `fecha_cierre`, `aviso_aceptado_at`, `aviso_version`),
  agregados a `models/index.js`. No se toca `cliente.js` (sin columna
  de Telegram: no hay vinculación).
- **Agente**: `src/lib/gemini/atencionCliente/` (junto a
  `proponerRutina.js`, mismo lib), con `agent.js` (loop REST),
  `tools/{planes,maquinas,productos,humano}.js` (equivalentes a
  `consultar_planes`/`consultar_maquinas`/`consultar_productos`/
  `derivar_humano` del proyecto viejo, sin `cliente.js` ni
  `membresia.js`/`pagos.js`/`asistencia.js` personales), y
  `config/{system,knowledge,rules}.json` adaptados a "Arena Gym"
  (`knowledge.json` incluye el texto y versión actual del aviso).
- **Telegram**: `src/lib/telegram/client.js` (`enviarMensaje`, y un
  `enviarAviso(chatId, texto, version)` con el teclado inline "Acepto")
  y `src/app/api/telegram/webhook/route.js`, protegido por
  `TELEGRAM_WEBHOOK_SECRET`. Lógica por tipo de `update`:
  - `callback_query` con el botón de aviso → marca
    `aviso_aceptado_at`/`aviso_version` y responde el `callback_query`
    (sin esto Telegram deja el botón "cargando" en el cliente).
  - `message`: si `telegram_update_id` ya existe, se ignora (dedup).
    Si `aviso_aceptado_at IS NULL`, reenvía el aviso y no llama a
    Gemini. Si el `estado` no es `IA_ACTIVA` en este momento (puede
    haber cambiado entre que se leyó y se va a responder: se
    re-verifica justo antes de llamar a Gemini y justo antes de
    mandar la respuesta), no se llama a Gemini ni se manda nada —
    ya la está viendo una persona.
- **Permisos**: módulo nuevo `atencion` en `permisos.js`, con
  `ver: [ADMIN, RECEPCION]`, `tomar: [ADMIN, RECEPCION]`,
  `responder: [ADMIN, RECEPCION]`; entrada en `MODULO_POR_RUTA` para
  `/dashboard/atencion-cliente` y en el sidebar de ADMIN y RECEPCION
  dentro del grupo "ATENCIÓN AL CLIENTE" (ya existe para RECEPCION; a
  ADMIN se le agrega, el builder decide en qué grupo visual).
- **APIs nuevas** (patrón de `/api/auditoria`:
  `verificarAuthPersonal` + `exigirPermiso`):
  - `GET /api/atencion-cliente` — lista por estado.
  - `GET /api/atencion-cliente/[id]/mensajes` — historial.
  - `POST /api/atencion-cliente/[id]/tomar` — el `UPDATE ... WHERE
    estado='PENDIENTE_RECEPCION' AND id_personal_atiende IS NULL`
    atómico; si afecta 0 filas (ya la tomó otra persona), responde 409.
  - `POST /api/atencion-cliente/[id]/mensajes` — solo si
    `estado='ATENDIDA_HUMANO'` y `id_personal_atiende` es quien llama;
    crea el mensaje, llama `enviarMensaje`, marca `entregado`.
  - `POST /api/atencion-cliente/[id]/devolver-ia` — vuelve a
    `IA_ACTIVA`, limpia `id_personal_atiende`.
  - `POST /api/atencion-cliente/[id]/cerrar` — `CERRADA` +
    `fecha_cierre`.
- **Confirmación de entrega a Telegram** (no cubierto por la migración
  ni por el proyecto viejo, mi llamada): `mensajes.entregado` se
  inserta en `FALSE` para `BOT`/`PERSONAL` y solo se pasa a `TRUE` si
  `enviarMensaje` devuelve éxito. Si falla, se queda en `FALSE`, se
  loguea el error, y la pantalla de Recepción muestra esa fila con una
  marca de "no entregado" — sin reintento automático (non-goal); si
  Recepción quiere reintentar, vuelve a mandar el mensaje a mano.
- **`tiempo_respuesta_ms`** (mi llamada): solo se calcula y guarda para
  filas `emisor='BOT'` (tiempo entre el mensaje del cliente que
  disparó la respuesta y el envío); queda `NULL` para `CLIENTE` y
  `PERSONAL`, igual que `fuente` ya es exclusivo de `BOT` en la
  migración — mismo criterio, para no mezclar después tiempos de IA
  con tiempos humanos en ningún reporte futuro.
- **Variables de entorno nuevas** en `.env.local` (mismos valores que
  ya usa el proyecto viejo): `TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_WEBHOOK_SECRET`.
- **Script**: `scripts/set-telegram-webhook.mjs` (adaptado del viejo)
  para reapuntar el webhook del bot a la URL de Arena Gym.
- Tests con Vitest (TDD, como el resto del repo): loop del agente con
  Gemini mockeado/`NODE_ENV==='test'` determinístico (mismo patrón que
  `proponerRutina.js`); aviso bloqueando toda respuesta hasta
  aceptarlo; toma atómica (dos llamadas concurrentes, solo una gana);
  derivación por pregunta personal; dedup por `telegram_update_id`;
  scoping de permisos en las rutas.

## Qué queda a cargo del builder

- Nombres exactos de archivos dentro de `tools/` y el límite de pasos
  del loop de function-calling (se recomienda 4, igual al proyecto
  viejo).
- Copy exacto del aviso, de los mensajes de derivación (personal /
  error de IA) y del botón inline.
- Detalle visual de `/dashboard/atencion-cliente` (lista + panel de
  chat + botones tomar/responder/devolver/cerrar), siguiendo el estilo
  ya usado en Auditoría/Clientes.
- En qué grupo del sidebar de ADMIN entra el ítem nuevo.
