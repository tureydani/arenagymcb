# Pagos mixtos — diseño

## Intención

Permitir registrar un pago de membresía dividido en varios canales de cobro
(ej. 100 Bs efectivo + 50 Bs tarjeta) como una sola operación lógica,
reutilizando la columna `pagos.id_grupo_pago` (UUID) que ya existe en el
schema (`arena_gym_schema.sql:188`, comentario línea 183: "Pago mixto =
varias filas con el mismo id_grupo_pago") pero que ningún código usa hoy.

## Goals

- El cajero puede dividir un pago en N líneas {canal_cobro, monto} desde el
  modal existente de "Registrar pago", vía un checkbox "Pago mixto".
- Un pago mixto se guarda como N filas en `pagos` compartiendo un mismo
  `id_grupo_pago` (UUID generado al crear).
- El listado de Pagos pagina por **operación lógica** (un pago mixto cuenta
  como una sola posición), no por fila física.
- Anular cualquier línea de un pago mixto anula el grupo completo, en una
  transacción, con el mismo motivo/responsable/fecha en todas las líneas.
- Los pagos simples (una sola línea, sin grupo) siguen funcionando exactamente
  igual que hoy, en el mismo endpoint.

## Non-goals / fuera de alcance

- No se valida el monto mixto contra un "saldo pendiente" de la membresía
  (ese control no existe hoy tampoco para pagos simples).
- No se toca el módulo `ventas` (tiene su propio `canal_cobro` de una sola
  fila; fuera de alcance).
- No se modifica `src/lib/db/listarPaginado.js` (el paginador genérico que
  usan el resto de los módulos) — el agrupamiento se resuelve con una
  consulta propia solo para `pagos`.

## Constraints (condiciones del usuario, obligatorias)

1. **Transacciones:** crear todas las líneas de un pago mixto dentro de una
   transacción Sequelize (`sequelize.transaction`). Si falla cualquier
   inserción, se revierte toda la operación.
2. **Agrupamiento real en la paginación:** el listado (`GET /api/pagos`)
   debe representar cada pago mixto como una sola posición en la página y en
   el total, calculado en SQL (no agrupado después en JS sobre una página ya
   recortada). Se resuelve con una consulta SQL propia del módulo de pagos
   (nuevo archivo en `src/lib/db/`), sin tocar `listarPaginado.js`.
3. **Validación en el servidor:** un pago mixto requiere mínimo 2 líneas;
   cada línea valida `canal_cobro` (debe estar en `CANALES_COBRO`) y
   `monto > 0` en el backend. El total no se recibe del frontend: se
   calcula server-side como la suma de las líneas recibidas.
4. **Anulación en grupo:** anular una línea de un grupo anula las demás
   líneas del mismo `id_grupo_pago` dentro de una transacción, con el mismo
   `motivo_anulacion`/`anulado_por`/`anulado_at`. Si la línea ya está
   anulada, 404 (igual que hoy). No se borra nada físicamente — el patrón de
   anulación + auditoría (trigger `trg_aud_pagos`) se mantiene sin cambios y
   dispara una vez por línea (comportamiento esperado del trigger). Se
   contempla concurrencia: las filas del grupo se bloquean (`SELECT ... FOR
   UPDATE`) antes de decidir si ya estaban anuladas, para que dos
   anulaciones concurrentes del mismo grupo no dupliquen el evento.
5. **Integridad operativa:** se mantienen sin cambios las validaciones
   existentes: jornada de caja abierta (`trg_pagos_jornada`), permisos
   (`pagos.crear`/`pagos.anular`/`pagos.ver` vía `exigirPermiso`), relación
   con `registro_membresias` (debe existir y no estar anulado).
6. **Interfaz:** la tabla de Pagos muestra un pago mixto como una sola fila
   con el monto total y una etiqueta "Mixto", con un desglose expandible por
   canal. El diálogo de anulación indica que se anulará la operación
   completa (todas sus líneas).
7. **Compatibilidad:** un pago simple (`POST /api/pagos` sin `lineas`) se
   comporta exactamente igual que hoy — mismo payload, misma respuesta.

## Approaches considerados (ya decididos con el usuario)

- **Entrada del formulario:** checkbox "Pago mixto" que alterna entre el
  formulario actual (un monto + un canal) y una lista dinámica de líneas
  {canal, monto} con total en vivo. Elegido sobre "siempre en modo lista" y
  "dos modales separados" por mantener el flujo simple sin tocar el camino
  feliz de un pago normal.
- **Visualización en tabla:** una fila agrupada por operación lógica, con
  etiqueta "Mixto" y desglose expandible. Elegido sobre "varias filas con
  etiqueta compartida" porque refleja que es una sola operación de negocio.

## Mi decisión técnica (implementación del agrupamiento en SQL)

Una sola consulta con CTEs agrupa por
`COALESCE(id_grupo_pago::text, id_pago::text)` y usa `json_agg` para traer
las líneas de cada grupo ya armadas; una segunda consulta (mismo CTE base)
cuenta los grupos para el total de la paginación — mismo patrón que
`src/lib/db/movimientosUnificados.js` (SQL crudo vía `sequelize.query`,
replacements nombrados, `QueryTypes.SELECT`). Esto evita el problema de
agrupar en JS sobre una página ya recortada por filas físicas.

## Mi decisión técnica (desglose expandible sin tocar DataTable)

El desglose expandible se resuelve dentro de la celda "Canal" de
`PageClient.tsx` (estado local `Set<string>` de grupos expandidos), no
agregando una fila de detalle nueva a `DataTable`. Mantiene
`src/components/ui/DataTable.tsx` genérico sin cambios.

## Mi decisión técnica (concurrencia en la anulación)

Tanto el camino de grupo como el de pago simple bloquean las filas
implicadas con `lock: t.LOCK.UPDATE` dentro de la transacción antes de leer
su estado `anulado`, y solo entonces deciden si proceden o devuelven 404
("ya anulado"). Esto evita que dos anulaciones concurrentes sobre el mismo
grupo disparen el trigger de auditoría dos veces.

## Qué queda a criterio del implementador

- Nombres exactos de variables/estado en el formulario (más allá de lo que
  fija el plan de implementación).
- Clases Tailwind exactas para el badge "Mixto" y el botón de expandir
  (seguir el estilo ya usado en `PageClient.tsx` para botones secundarios).
