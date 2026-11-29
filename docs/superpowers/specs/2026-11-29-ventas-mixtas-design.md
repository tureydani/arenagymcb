# Ventas Mixtas — Design

## Intent

La pantalla de Pagos ya permite partir el cobro de una membresía en varias
líneas de `canal_cobro` (ej. 100 Bs efectivo + 50 Bs tarjeta), guardadas
como varias filas de `pagos` que comparten `id_grupo_pago`. El cajero
quiere la misma función en la ventana de **Ventas** (productos): poder
cobrar una venta en más de un canal a la vez.

## Por qué ahora

Pedido directo: "agregar la misma función de pagos mixtos a la ventana de
ventas". El caso de uso es el mismo (un cliente paga parte en efectivo,
parte con tarjeta/QR/transferencia) pero aplicado a la venta de productos
en vez de a la inscripción de membresía.

## Goals

- Dividir el cobro de una venta en ≥2 líneas de `canal_cobro`, cada una con
  su monto, que sumen exactamente el total calculado por el servidor
  (igual que hoy: precio × cantidad, con mayoreo si aplica — nunca se
  confía en un total que mande el cliente).
- El listado de Ventas agrupa esas líneas en una sola fila lógica, con un
  desplegable "Mixto ▸" igual al de Pagos.
- Anular cualquier línea del grupo anula todo el grupo (mismo
  `motivo_anulacion`/`anulado_por`/`anulado_at`), con bloqueo de filas para
  que dos anulaciones concurrentes no puedan las dos tener éxito — y el
  stock de los productos se repone **una sola vez** por grupo, no una vez
  por línea.
- El timeline de "Caja actual" y la vista `v_jornada_resumen` (arqueo,
  efectivo esperado) siguen funcionando sin tocarlos.
- Una venta normal (sin líneas mixtas) se comporta exactamente igual que
  hoy — cero cambios de comportamiento para ese camino.

## Non-goals

- No cambia `detalle_ventas` ni cómo se calculan `stock`/`precio_mayoreo`.
- No cambia ninguna vista (`v_jornada_resumen`, `v_resultado_mensual`) ni
  ningún trigger de `arena_gym_schema.sql`.
- No cambia el modal "Ver detalle" más allá de que siga mostrando los
  productos correctos para una venta mixta.
- `pagos` no se toca; esto es exclusivamente del lado de `ventas`.

## Anti-goals (fallaría aunque "funcione")

- Confiar en un total mandado por el frontend para una venta mixta, en
  vez de recalcularlo de los productos como ya se hace hoy.
- Reponer el stock dos veces (una por cada línea de pago) al anular una
  venta mixta — el stock pertenece a los **productos**, no a las líneas
  de cobro.
- Que un boundary de paginación corte una venta mixta en dos páginas.
- Que dos anulaciones concurrentes sobre el mismo grupo tengan éxito las
  dos (doble evento de auditoría, estado inconsistente).

## Constraints

- La migración que agrega `id_grupo_venta` también actualiza, en el mismo
  commit, el comentario de `arena_gym_schema.sql:214`
  (`-- = SUM(detalle_ventas.subtotal)`) para aclarar que eso solo vale
  para una venta sin grupo o para la fila primaria de un grupo — no es un
  invariante de cada fila individual del grupo (decisión del builder
  check: dejar el comentario tal cual confundiría al próximo que lea el
  esquema).
- Migración aditiva nueva: `ventas.id_grupo_venta UUID NULL` (mismo rol
  que ya tiene `pagos.id_grupo_pago`, que ya existía sin usar — en
  `ventas` no hay un equivalente previo, así que esta sí es una columna
  nueva, pero nullable y sin tocar ninguna otra cosa del esquema).
- Ninguna vista ni trigger de `arena_gym_schema.sql` se modifica.
- Exactamente una fila del grupo (la primera línea, `lineas[0]`) carga los
  `detalle_ventas` (los productos reales) y descuenta stock; las demás
  filas del grupo son "líneas de cobro" puras — mismo `id_jornada`,
  `id_cliente`, `id_personal`, `id_grupo_venta`, pero sin `detalle_ventas`.
- Cada fila del grupo sigue cumpliendo el CHECK existente `total > 0`: el
  `total` de cada fila es el monto de **esa línea**, no el total completo
  de la venta (igual criterio que ya usa `pagos.monto` por línea).
- Validación servidor, antes de crear cualquier fila (atómico, cero
  filas si falla algo):
  - `lineas.length >= 2`, cada línea con `canal_cobro` ∈ `CANALES_COBRO` y
    `monto > 0`.
  - La suma de `lineas[].monto` debe igualar el total calculado de los
    productos (mismo cálculo que hoy: precio o precio_mayoreo × cantidad,
    con el stock ya validado) — si no coincide, 400 y no se crea nada ni
    se descuenta stock.
- Anulación: igual patrón que
  `src/app/api/pagos/[id]/anular/route.js` — bloquear
  (`SELECT ... FOR UPDATE`) todas las filas del `id_grupo_venta`,
  revalidar `anulado` después del lock, actualizar todas en una
  transacción; pero el stock se repone **una sola vez**, leyendo
  `detalle_ventas` solo de la fila primaria del grupo (nunca de las
  filas-de-cobro, que no tienen detalle).
- `GET /api/ventas` agrupa en SQL por
  `COALESCE(id_grupo_venta::text, id_venta::text)` — nuevo helper
  `src/lib/db/listarVentasAgrupadas.js`, mismo patrón CTE que
  `listarPagosAgrupados.js`; `listarPaginado.js` no se toca.
- **"Ver detalle" / `GET /api/ventas/[id]` (decisión, ver hallazgo del
  builder check):** el `total` de una fila individual del grupo es solo
  el monto de esa línea, no el total de productos — mostrar ese valor
  como "Total" en el detalle de una venta mixta sería engañoso para el
  cajero. Decisión: `listarVentasAgrupadas` devuelve, por cada grupo, los
  `detalle_ventas` de la fila primaria y `monto_total` (= suma de líneas,
  que por construcción siempre coincide con el total real de productos,
  tanto en el camino legado como en el mixto). `PageClient.tsx` deja de
  llamar a `GET /api/ventas/[id]` para "Ver detalle": el modal se llena
  directo desde la fila agrupada que ya tiene todo (productos + total +
  líneas de cobro). `GET /api/ventas/[id]` queda sin usar desde el
  frontend tras este cambio — se puede dejar tal cual (sigue devolviendo
  una fila individual, uso interno/futuro) o borrarlo; se deja esa
  decisión de limpieza al que implemente, no cambia el comportamiento.
- `src/lib/db/movimientosUnificados.js`: el `BASE_UNION` gana una columna
  `v.id_grupo_venta` para las filas `VENTA` (hoy pone `NULL::uuid` ahí),
  igual de aditivo que como ya está `p.id_grupo_pago` para `PAGO`.
- `CajaActual.tsx`: la advertencia de anular que ya existe para pagos
  mixtos ("se anularán también sus otras líneas…") se extiende a ventas
  con `id_grupo_venta`.
- RBAC de `ventas` no cambia (`ver`/`crear`: ADMIN+RECEPCION, `anular`:
  ADMIN) — se mantienen los mismos `exigirPermiso` existentes.

## Approaches (decidido en conversación)

- **A — mismo patrón que Pagos (elegida).** Columna nueva
  `id_grupo_venta`, varias filas de `ventas` por grupo, cada una con su
  propio `canal_cobro`/`monto`. No toca ninguna vista ni trigger: la suma
  por canal de `v_jornada_resumen` sigue funcionando sola porque cada fila
  sigue teniendo un solo canal real.
- **B — tabla hija `venta_pagos`** (descartada). Una venta = una fila con
  su total y sus productos; las líneas de pago en una tabla aparte. Más
  "limpio" en el papel, pero obliga a reescribir `v_jornada_resumen` (pieza
  compartida por todo Caja: arqueo, PDF, CSV) para que sume desde la tabla
  nueva. Se descartó por tocar algo compartido que A deja intacto.

## Review Focus (para quien implemente/revise)

- Una venta mixta con 1 sola línea, o con una línea de `monto <= 0` /
  `canal_cobro` inválido, debe rechazarse con 400 y no crear ninguna fila
  ni descontar stock.
- La suma de las líneas que no coincide con el total real de los
  productos (ej. alguien manda líneas que suman 150 para una venta de
  120 en productos) debe rechazarse con 400, sin tocar stock.
- Anular cualquier línea del grupo repone el stock **una sola vez**
  (verificar explícitamente que no se duplica el `stock + cantidad` por
  cada fila del grupo).
- Dos anulaciones concurrentes sobre el mismo grupo: una 200, la otra 404
  — nunca las dos 200.
- Un boundary de paginación no debe partir una venta mixta en dos páginas
  del listado agrupado.
- `GET /api/ventas` y `PATCH /api/ventas/[id]/anular` siguen exigiendo los
  mismos permisos (`ver`/`anular`) después del cambio.
- El timeline de "Caja actual" sigue filtrando por canal correctamente
  para una venta mixta (cada fila del grupo se filtra por su propio canal,
  igual que ya pasa con pagos).

## Qué queda para quien construya

- El SQL exacto de `listarVentasAgrupadas` (nombres de CTE, cómo traer los
  productos del grupo — join a `detalle_ventas` solo por los ids de venta
  del grupo, ya que solo una fila los tiene).
- Redondeo/tolerancia exacta al comparar `sum(lineas)` contra el total
  calculado (recomendado: comparar en centavos/enteros, no floats).
- Estructura de tests, calcada de `tests/pagos.test.ts` +
  `tests/listarPagosAgrupados.test.ts` — **con limpieza en `afterAll`
  desde el principio** (la lección de pagos mixtos: sin esto, cada corrida
  deja clientes/productos de prueba permanentes en la base de desarrollo).
- UI de "Registrar venta": checkbox "Venta mixta" + líneas dinámicas,
  mismo patrón visual que ya tiene el modal de Pagos.
