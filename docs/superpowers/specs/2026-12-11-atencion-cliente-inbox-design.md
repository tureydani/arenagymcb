# Rediseño de Atención al Cliente — bandeja de conversaciones

## Intención y por qué

La pantalla actual (`AtencionClientePageClient.tsx`) es una tabla con un
`<select>` de estado y un modal para chatear. Para la recepcionista que la
usa todo el día, eso significa: no ve de un vistazo cuántas conversaciones
hay en cada estado, no sabe de qué trata una conversación pendiente sin
abrirla, y cada mensaje implica abrir/cerrar un modal.

El objetivo es una bandeja de conversaciones tipo "inbox de soporte":
lista a la izquierda, chat abierto a la derecha, sin modal, con contadores
y vista previa visibles sin hacer clic.

## Alcance (Opción B, confirmada por el usuario)

Incluye cambios mínimos de backend, no solo de frontend:

1. Capturar el nombre de contacto de Telegram (`first_name` [+ `last_name`]
   o `username` como respaldo) y guardarlo en la conversación.
2. Preview del último mensaje y conteos por estado en el listado, para que
   la bandeja no dependa de abrir cada conversación.

## Objetivos

- La recepcionista identifica una conversación (quién es, de qué trata,
  qué tan urgente) sin abrirla.
- Cambiar de conversación no implica cerrar/abrir nada; es un clic en la
  lista.
- Los contadores de "Pendientes" / "En atención" son visibles apenas se
  entra al módulo.
- El chat distingue visualmente quién escribió cada mensaje (cliente, IA,
  personal) sin ambigüedad.

## No-objetivos

- No se implementa un sistema de "visto/no visto" por mensaje (no existe
  esa columna y agregarla es un cambio de esquema mayor que excede esta
  iteración). La bandeja no mostrará contadores de "mensajes nuevos" por
  conversación; el indicador de urgencia es el tiempo de espera, no un
  contador de no-leídos.
- No se agregan "respuestas rápidas" (plantillas) en esta iteración.
- No se agrega notificaciones push/sonido.
- No se toca el flujo de Gemini/IA ni el webhook de Telegram más allá de
  guardar el nombre de contacto.

## Anti-objetivos

- Que la lista se vuelva una fila de tarjetas grandes y coloridas. El
  color debe ir en indicadores pequeños (punto, chip), nunca en el fondo
  de toda la fila.
- Que la bandeja oculte conversaciones de otros compañeros: "En atención"
  debe seguir mostrando todas las conversaciones activas de personal, no
  solo las propias (igual que hoy). Solo *responder* queda restringido a
  quien la tomó.

## Restricciones del esquema actual

- `conversaciones` no tiene nombre de cliente, solo `chat_id` y `canal`.
  Telegram sí manda el nombre en cada update (`message.chat.first_name`,
  `last_name`, `username`); hay que agregarlo con una migración.
- No hay flag de "leído" en `mensajes`. Por eso el no-objetivo de arriba.
- Los estados existentes son `PENDIENTE_RECEPCION`, `ATENDIDA_HUMANO`,
  `IA_ACTIVA`, `CERRADA`. No hay un estado "resuelta por IA" separado de
  "cerrada": una conversación que la IA resolvió sola termina en
  `CERRADA` igual que una que cerró un recepcionista. La pestaña "IA" de
  la bandeja muestra conversaciones **en curso** atendidas por la IA
  (`IA_ACTIVA`), no un historial de resueltas; eso vive en "Cerradas".
  Esto es una decisión mía, no literal al mockup del usuario, porque el
  estado que pide el mockup no existe en los datos.

## Enfoques considerados

- **A — Solo frontend:** reorganizar en lista + panel sin tocar backend.
  Descartado: sin preview de texto ni nombre, la lista no se diferencia
  de la tabla actual más que visualmente.
- **B — Frontend + backend mínimo (elegido):** agrega preview de último
  mensaje, conteos por estado y nombre de contacto de Telegram. Es el
  mínimo necesario para que la bandeja aporte algo que la tabla no tenía.

## Diseño — Backend

### Migración

Nueva migración `scripts/migrations/2026-12-11-conversaciones-nombre-contacto.sql`:

```sql
ALTER TABLE conversaciones ADD COLUMN nombre_contacto VARCHAR(255);
```

Nullable, sin default: conversaciones viejas quedan en `NULL` y el
frontend muestra el `chat_id` como respaldo (ningún backfill retroactivo,
Telegram no expone el nombre fuera de un update entrante).

### Webhook (`src/app/api/telegram/webhook/route.js`)

En `obtenerOCrearConversacion`, al crear la conversación, y también al
procesar cada mensaje entrante (`manejarMensaje`), actualizar
`nombre_contacto` a partir de `message.chat`:

```js
function nombreDeContacto(chat) {
  const nombre = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
  return nombre || (chat.username ? `@${chat.username}` : null);
}
```

Se actualiza en cada mensaje (no solo al crear) porque un contacto puede
cambiar su nombre de Telegram entre conversaciones; es un `UPDATE` barato
sobre una fila ya leída, no una query nueva.

Esto se hace también en el camino de "aviso no aceptado todavía": en
`manejarMensaje`, `obtenerOCrearConversacion` ya se llama antes del gate
del aviso, así que `nombre_contacto` se actualiza ahí mismo (no se espera
a que el contacto acepte el aviso). Un contacto nuevo que manda varios
mensajes antes de aceptar el aviso ya aparece con su nombre en la bandeja
desde el primer mensaje, en vez de mostrar solo el `chat_id` hasta que
acepte.

### `listarConversaciones.js`

Dos agregados sobre la query actual:

1. Preview del último mensaje: un `LEFT JOIN LATERAL` (o subquery
   correlacionada) a `mensajes` ordenado por `fecha_hora DESC LIMIT 1`,
   trayendo `contenido` y `emisor`. Se trunca a ~80 caracteres en el
   frontend, no en SQL.
2. Conteos por estado: una función nueva, `contarConversacionesPorEstado()`,
   que hace `SELECT estado, COUNT(*) FROM conversaciones WHERE estado <>
   'CERRADA' GROUP BY estado` (las cerradas no se cuentan en el header,
   solo laspendientes/en atención/IA activa importan como contador vivo).
   Se expone en el mismo `GET /api/atencion-cliente` como campo `conteos`
   del body, para no multiplicar roundtrips desde el frontend.

Ninguna de las dos toca `estado` ni los endpoints de acción (tomar,
responder, devolver a IA, cerrar): esos ya funcionan y no cambian.

## Diseño — Frontend

### Layout de la página

Tres niveles, dentro del `<main>` del dashboard (sin pelear con el padding
existente, usando el alto disponible):

```
Atención al cliente                                    [Pendientes 5] [En atención 2] [IA 3]
──────────────────────────────────────────────────────────────────────────────────────────
[Pendientes (5)] [En atención (2)] [IA (3)] [Cerradas] [Todas]     Buscar...
──────────────────────────────────────────────────────────────────────────────────────────
┌─ Lista (35%) ──────────────┐┌─ Panel de chat (65%) ─────────────────────────────────────┐
│ María Fernández      10:42 ││ María Fernández · Telegram                    [●Pendiente] │
│ ¿Cuánto cuesta...   🟠     ││ ────────────────────────────────────────────────────────  │
│ ─────────────────────────  ││  Cliente: ¿Cuánto cuesta la mensualidad?         10:40    │
│ Carlos Rojas         10:15 ││  Asistente IA: Depende del plan...               10:40    │
│ Quiero hablar con... 🔵     ││  Cliente: Prefiero hablar con alguien             10:42   │
│ ─────────────────────────  ││                                                            │
│ ...                        ││ [Escribir respuesta...............] [Enviar]              │
│                            ││ [Tomar conversación] / [Devolver a IA] [Cerrar]           │
└────────────────────────────┘└────────────────────────────────────────────────────────────┘
```

- Columna izquierda (~35%, mínimo ~280px): lista de conversaciones,
  scrollable independiente del panel derecho.
- Columna derecha (~65%): encabezado de la conversación + historial +
  input + acciones, todo dentro de la misma vista, sin modal.
- Reemplaza el `<select>` de estado por pestañas (tabs) con contador cada
  una. El contador viene de `conteos` (sección backend); "Cerradas" y
  "Todas" no muestran contador porque no se consideran "pendientes de
  acción".
- Buscar: filtra client-side sobre las filas ya cargadas de la página
  actual (por nombre de contacto o `chat_id`), sin nuevo parámetro de
  backend. Si el usuario quiere buscar en todo el historial más adelante,
  es una iteración futura.

### Lista de conversaciones (columna izquierda)

Cada fila (no tarjeta grande, fila compacta tipo lista de mail):

- Nombre de contacto (o `chat_id` si no hay nombre) + hora relativa del
  último mensaje.
- Preview de una línea: `emisor: contenido` truncado (ej. "Cliente: ¿Cuánto
  cuesta...").
- Punto de color pequeño a la izquierda según estado (reutilizando
  `--warning` pendiente, `--accent` en atención, `--text-secondary` IA,
  sin punto en cerradas) — nunca fondo de fila completo.
- Si es `PENDIENTE_RECEPCION`, muestra tiempo de espera relativo
  (`hace 12 min`) calculado desde `fecha_derivacion`.
- Si es `ATENDIDA_HUMANO`, muestra quién la atiende (nombre corto).
- Fila seleccionada: fondo `--accent-bg`, borde izquierdo `--accent`
  (mismo patrón que el ítem activo del sidebar, para consistencia).
- Clic en una fila: la abre en el panel derecho. Si es
  `PENDIENTE_RECEPCION`, el clic en la fila la abre en modo lectura con
  un botón "Tomar conversación" destacado en el panel, no en la lista (la
  lista ya no tiene botones de acción inline salvo quizá un ícono de
  tomar rápido — decisión del builder, ver "Qué queda al builder").

### Panel de chat (columna derecha)

- **Encabezado:** nombre de contacto, `canal` + `chat_id` chico debajo,
  chip de estado (mismo color que el punto de la lista), y si
  corresponde "Atiende: Nombre Apellido".
- **Historial:** mensajes del cliente alineados a la izquierda con fondo
  `--background`; respuestas de IA y de personal alineadas a la derecha,
  diferenciadas por etiqueta ("Asistente IA" vs nombre del recepcionista)
  y color de texto, nunca mezcladas sin etiqueta (ya lo hace el código
  actual vía `ETIQUETA_EMISOR`, se conserva).
- **Input:** igual que hoy (campo + botón Enviar + Enter para enviar),
  pero fijo abajo del panel en vez de dentro de un modal.
- **Acciones:** mismas tres que ya existen (`Tomar conversación` si está
  pendiente y no asignada; `Devolver a la IA` / `Cerrar conversación` si
  es mía y está `ATENDIDA_HUMANO`), ahora como barra de acciones dentro
  del panel, no al pie de un modal.
- **Sin selección:** estado vacío con mensaje "Selecciona una conversación
  para ver los mensajes", sin layout roto.

### Colores

Se reutilizan los tokens que ya existen en `globals.css`
(`--accent`, `--warning`, `--success`, `--text-secondary`, `--surface*`).
No se crea una paleta nueva para este módulo. Mapeo de estado → color:

| Estado | Color |
|---|---|
| `PENDIENTE_RECEPCION` | `--warning` |
| `ATENDIDA_HUMANO` | `--accent` |
| `IA_ACTIVA` | `--text-secondary` (neutro, no es urgente) |
| `CERRADA` | sin color / `--surface-border` |

### Polling

Se mantiene el refetch cada 15s que ya existe (`REFETCH_MS`), aplicado a
la lista completa (conteos incluidos). No se agrega WebSocket/SSE en esta
iteración.

El panel de chat abierto también se refresca en el mismo intervalo de
15s: mientras hay una conversación seleccionada, además del refetch de la
lista se vuelve a pedir `/atencion-cliente/:id/mensajes` y se agregan los
mensajes nuevos sin perder el scroll (si el usuario está al final del
historial, se sigue al final; si scrolleó hacia arriba a leer algo viejo,
no se le mueve la posición). Es necesario para que la recepcionista pueda
dejar un chat abierto todo el día y vea los mensajes del cliente sin
cerrar y volver a abrir — es el punto central del rediseño.

### Selección y reconciliación con el refetch de la lista

La conversación abierta se rastrea por `id_conversacion`, no por la fila
completa (el código actual guarda la fila entera en
`conversacionAbierta`, lo que queda obsoleto en cuanto el refetch trae
una fila distinta para ese id). En cada refetch de la lista:

- Si el `id_conversacion` abierto sigue en los datos devueltos, se
  actualiza su estado/`personalAtiende` en el panel (por ejemplo, el chip
  de estado cambia de color si alguien más la tomó).
- Si el `id_conversacion` abierto ya no aparece en los datos (porque
  cambió de estado y salió del filtro de la pestaña activa, o porque otro
  recepcionista la tomó o cerró), el panel **no se cierra solo** — eso
  interrumpiría a quien esté escribiendo una respuesta. En su lugar se
  muestra un aviso discreto arriba del historial (ej. "Esta conversación
  ahora la atiende Carlos Rojas" o "Esta conversación fue cerrada") y se
  ocultan los botones de acción que ya no correspondan (no se puede
  "Tomar" algo que ya tomó otro, ni "Cerrar" algo ya cerrado). El usuario
  decide cuándo salir del panel.

## Componentes nuevos

- `BandejaConversaciones` (lista, columna izquierda).
- `PanelChat` (columna derecha, header + historial + input + acciones).
- Iconos nuevos en `icons.tsx` siguiendo el mismo estilo (stroke,
  `currentColor`, 24 viewBox): enviar, buscar, devolver a IA
  (flecha circular), cerrar conversación.
- Se elimina el uso de `DataTable`, `Modal` y `Pagination` en esta
  pantalla (paginación de la lista: scroll infinito simple o "cargar
  más" al final — decisión del builder, ver abajo).

## Qué queda al builder

- Si la lista usa paginación con botón "cargar más" o scroll infinito.
- Si el botón "Tomar conversación" también aparece como ícono rápido en
  la fila de la lista, o solo dentro del panel al abrir la conversación
  pendiente (ambas opciones son razonables; el builder elige y lo nota
  en el PR).
- Formato exacto de "hace X min" (librería existente si el proyecto ya
  tiene una, o cálculo manual simple).
- Breakpoint/comportamiento en mobile si el dashboard ya tiene uno
  definido en otra pantalla; si no, no es objetivo de esta iteración (el
  panel de recepción se usa en escritorio).
