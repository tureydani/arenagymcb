# Ventana de Auditoría — diseño

## Intención y por qué

La base de datos ya registra, automáticamente, cada vez que un pago,
venta, inscripción (`registro_membresias`), asistencia o movimiento de
caja se anula (tabla `auditoria`, poblada por el trigger
`fn_auditar_anulacion`, ver `arena_gym_schema.sql:440-515`). Hoy nadie
puede leer esa tabla: no hay modelo, API ni pantalla.

Se construye una pantalla de **Auditoría** para que:
- El **administrador** pueda entender por qué varió una caja (p. ej. un
  pago anulado después del cierre, o una venta que se corrigió a mitad
  de jornada), con filtros por usuario, tipo de registro, rango de
  fechas y jornada.
- **Recepción** pueda revisar sus propias anulaciones antes de que el
  administrador le pregunte por una caja que no cuadró, sin ver las de
  otros recepcionistas (evita fricción, no le aporta a su trabajo).
- **Entrenador** no accede: sus únicas anulaciones posibles son de
  asistencias, y ya las maneja en su pantalla normal.

## Goals

- Listado de solo lectura de la tabla `auditoria`, con paginación.
- Scoping por rol en el servidor (nunca solo en el cliente):
  - ADMIN: todo, con filtros de usuario (`id_personal`), tipo de
    entidad, fecha desde/hasta, jornada.
  - RECEPCION: solo filas donde `auditoria.id_personal` es su propio
    `id_personal` (forzado en el servidor, se ignora cualquier filtro
    de usuario que intente mandar); puede filtrar por tipo y fecha.
  - ENTRENADOR: sin acceso (ni en el sidebar ni en la ruta).
- Cada fila muestra: fecha/hora, tipo de entidad (etiqueta legible),
  id del registro, motivo, quién anuló (oculto para RECEPCION, es
  redundante con "son mis propias filas"), monto y jornada cuando el
  tipo de entidad los tiene. Un "ver detalle" expande el snapshot JSON
  completo (antes/después).

## Non-goals

- No se audita CREAR/EDITAR/REACTIVAR/CERRAR: el trigger actual solo
  inserta en `auditoria` cuando `anulado` pasa de `false` a `true`. No
  se toca el trigger ni se agregan nuevos eventos de auditoría en esta
  entrega.
- No se muestran nombres de cliente/producto resueltos por join; se
  deja al "ver detalle" con el JSON crudo (ver Approach, más abajo).
- No reemplaza el panel "anulaciones posteriores al cierre" de
  `PanelCierre.tsx` (acotado a una jornada); Auditoría es la vista
  global y transversal, independiente de ese panel.
- Sin exportación CSV/PDF en esta primera versión.

## Anti-goals

- Que RECEPCION pueda ver, filtrar o inferir anulaciones de otro
  recepcionista.
- Que la pantalla permita reactivar, editar o anular nada: es 100%
  lectura.

## Constraints

- `auditoria.id_entidad` es un entero genérico sin FK tipada; no hay
  columna que diga a qué tabla apunta `entidad` más que el propio
  string (`'pagos'`, `'ventas'`, `'registro_membresias'`,
  `'asistencias'`, `'movimientos_caja'`, tal como los pone
  `TG_TABLE_NAME` en el trigger).
- Solo `pagos`, `ventas` y `movimientos_caja` tienen `id_jornada`.
  `registro_membresias` y `asistencias` no pertenecen a ninguna
  jornada. El filtro de jornada, cuando se usa, debe excluir esas dos
  entidades sin producir error.
- El scoping de RECEPCION ocurre siempre en el `WHERE` del servidor,
  usando `payload.id_personal` del JWT ya verificado — nunca confiando
  en un parámetro que mande el cliente.
- Un usuario con ambos roles (ADMIN y RECEPCION) recibe la vista ADMIN
  completa: mismo criterio que ya usa `rolPrincipal()` para el sidebar
  (ADMIN gana cuando hay varios roles). El endpoint decide esto con
  `payload.roles.includes('ADMIN') ? 'ADMIN' : 'RECEPCION'`, no con
  "¿tiene RECEPCION?" primero.

### Permiso de anulación: RECEPCION pasa a poder anular pagos/ventas/inscripciones

Hoy (`src/lib/auth/permisos.js`) **solo ADMIN** puede anular en
`pagos`, `ventas`, `inscripciones`, `asistencias` y `caja`
(movimientos de caja). Como `auditoria.id_personal` guarda a quién
*anuló*, si RECEPCION nunca anula nada, la vista de auditoría de
RECEPCION quedaría siempre vacía — rompe el propósito de la pantalla
("recepción revisa sus propias anulaciones antes de que el admin
pregunte").

Se amplía el permiso, acotado a lo que pidió el caso de uso original
(pago, inscripción o venta — no asistencias ni caja):
```js
inscripciones: { ..., anular: [ADMIN, RECEPCION] },
pagos:         { ..., anular: [ADMIN, RECEPCION] },
ventas:        { ..., anular: [ADMIN, RECEPCION] },
```
`asistencias.anular` y `caja.anular` **quedan como están** (solo
ADMIN) — no se tocan, porque no están en el alcance pedido. Esto
también habilita que los botones "Anular" de las pantallas de Pagos,
Ventas e Inscripciones (hoy gateados con `tienePermiso(roles, ...,
'anular')`, ver `ventas/PageClient.tsx:66`) se muestren para
RECEPCION — es un efecto esperado del cambio, no un bug.

## Approaches

**A — directo desde `auditoria`, sin joins por entidad (elegido).**
El propio `datos_nuevos` (JSONB) ya es la foto completa de la fila al
momento de anularse: `monto`/`total`, `canal_cobro`, `id_jornada`
(cuando aplica), etc. Se lee `auditoria` con un único join a
`personal` (nombre de quien anuló) y se extraen del JSON los campos
que la fila necesita mostrar (monto, jornada). El filtro de jornada es
`datos_nuevos->>'id_jornada' = :id`. Nombres de cliente/producto no se
resuelven: quedan en el "ver detalle" como parte del JSON crudo.

**B — joins por entidad (como `resumenJornada.js`).**
Un UNION con join a `pagos`/`ventas`/`registro_membresias`/
`asistencias`/`movimientos_caja` para traer nombre de cliente,
producto, etc. Más bonito, pero duplica la lógica que ya existe para
el panel de cierre, son 5 queries a mantener, y cada entidad tiene
columnas distintas — complica los 4 filtros combinados que pide ADMIN.

Se eligió **A**: es la lectura natural de una tabla evento+snapshot,
no duplica nada existente, y los 4 filtros de ADMIN salen de columnas
propias de `auditoria` (o del JSON) sin lógica especial por tipo.

**Ventas mixtas, agrupadas por `id_grupo_venta`.** Anular una venta
mixta (varias líneas con el mismo `id_grupo_venta`, ver
`ventas/[id]/anular/route.js`) actualiza todas sus líneas en una sola
transacción, pero el trigger `trg_aud_ventas` corre `FOR EACH ROW`: una
sola acción de anular genera N filas de `auditoria` (mismo motivo,
mismo `id_personal`, `fecha_hora` casi idéntica, distinto
`id_entidad`/snapshot). Mostrarlas sueltas se vería como 2-3
anulaciones casi idénticas para una sola acción real. `listarAuditoria`
agrupa en memoria las filas de `entidad = 'ventas'` que comparten
`datos_nuevos->>'id_grupo_venta'` (cuando no es null) en una sola fila
de resultado: motivo/personal/fecha de cualquiera del grupo, monto =
suma de los `total` del grupo, y el detalle conserva las N líneas para
el "ver detalle". Ventas simples (`id_grupo_venta` null) no se agrupan.
Este mismo criterio de agrupar por `id_grupo_venta` ya lo usa el resto
de la app (p. ej. la vista unificada de caja), así que no es un
concepto nuevo.

## Lo que se construye

### 1. Modelo Sequelize — `src/lib/db/models/auditoria.js`
Mapea 1:1 la tabla `auditoria` (ver columnas arriba), `timestamps:
false`, siguiendo el patrón de `pago.js`. Se registra en
`models/index.js`:
```js
Auditoria.belongsTo(Personal, { foreignKey: 'id_personal', as: 'personal' });
```

### 2. Permisos — `src/lib/auth/permisos.js`
- Nuevo módulo `auditoria: { ver: [ADMIN, RECEPCION] }`.
- Nueva entrada en `MODULO_POR_RUTA`: `/dashboard/auditoria` →
  `'auditoria'`.
- Nueva entrada de sidebar en ambas plantillas: `{ href:
  '/dashboard/auditoria', label: 'Auditoría' }` — dentro de "FINANZAS Y
  OPERACIONES" para ADMIN, dentro de "OPERACIONES" para RECEPCION. No
  se agrega a la plantilla de ENTRENADOR.

### 3. Función de listado — `src/lib/db/listarAuditoria.js`
Construye el `where` a partir del payload del JWT y la querystring:
- Rol efectivo = `payload.roles.includes('ADMIN') ? 'ADMIN' :
  'RECEPCION'` (ADMIN gana si tiene ambos, igual que `rolPrincipal()`).
- RECEPCION: fuerza `id_personal = payload.id_personal`; cualquier
  `id_personal` que venga en la query se ignora.
- ADMIN: acepta `id_personal` (filtro "usuario"), `entidad`, `desde`/
  `hasta` (sobre `fecha_hora`), `id_jornada` (sobre
  `datos_nuevos->>'id_jornada'`, aplicado solo si `entidad` no viene o
  es una de las 3 que tienen jornada; si el `entidad` elegido es
  `registro_membresias` o `asistencias`, un `id_jornada` recibido se
  ignora en vez de romper la consulta).
- Ambos roles: paginación con el mismo criterio de `listarPaginado`
  (page/limit), `order: [['fecha_hora', 'DESC']]`, `include` a
  `Personal` para el nombre de quien anuló.
- Antes de paginar, las filas con `entidad = 'ventas'` y
  `datos_nuevos->>'id_grupo_venta'` no nulo se agrupan (ver sección
  "Ventas mixtas" en Approaches) en una sola fila lógica por grupo.
  Como esto cambia cuántas "filas" hay por página, la paginación se
  aplica sobre el resultado ya agrupado, no sobre las filas crudas de
  `auditoria` (el query trae de más y se agrupa/pagina en memoria, o
  se pagina con una subquery que cuenta grupos — queda al criterio del
  que construya, mientras el resultado final esté bien paginado).
- Devuelve `{ data, total, page, limit }`.

### 4. Endpoint — `src/app/api/auditoria/route.js`
Solo `GET`. `verificarAuthPersonal` + `exigirPermiso(payload,
'auditoria', 'ver')`. Lee la querystring, llama a `listarAuditoria`
pasándole `payload` completo (para el scoping de RECEPCION).

### 5. Pantalla — `src/app/dashboard/auditoria/page.tsx` +
`AuditoriaPageClient.tsx`
Fetch manual en `useEffect` con estado de filtros (no
`useCrudResource`, porque esta vista es de solo lectura con filtros
propios, sin crear/anular), siguiendo el patrón de `PanelCierre.tsx`.
- ADMIN ve 4 controles: selector de usuario (carga `/personal?
  limit=100`), selector de tipo (etiquetas legibles, ver punto 6),
  rango de fechas desde/hasta, selector de jornada (deshabilitado
  cuando el tipo elegido es Inscripción o Asistencia).
- RECEPCION ve solo tipo y rango de fechas; encabezado "Tus
  anulaciones" en vez de "Auditoría"; sin columna "Quién anuló".
- Columnas: Fecha, Tipo, ID, Motivo, Quién anuló (oculta para
  RECEPCION), Monto (si aplica), Jornada (si aplica), botón "Ver
  detalle" → `Modal` con el JSON antes/después.
- Paginación con el componente `Pagination` existente.

### 6. Etiquetas de entidad
Constante compartida `{ pagos: 'Pago', ventas: 'Venta',
registro_membresias: 'Inscripción', asistencias: 'Asistencia',
movimientos_caja: 'Movimiento de caja' }`, usada en el selector de
tipo y en la columna "Tipo".

## Lo que queda a criterio del que construya

- Dónde vive exactamente la constante de etiquetas (archivo propio o
  inline) — libre, siguiendo la convención del repo.
- El detalle visual del modal "ver detalle" (tabla clave/valor vs JSON
  con pretty-print) — libre, al estilo de los demás modales del repo.
- Qué control usar para el rango de fechas — revisar si ya hay un
  patrón reusable en el repo antes de improvisar uno nuevo.
