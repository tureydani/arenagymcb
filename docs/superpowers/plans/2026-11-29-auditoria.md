# Ventana de Auditoría — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar acceso de lectura a la tabla `auditoria` (ya poblada por trigger en cada anulación) desde una pantalla nueva del dashboard, con alcance distinto por rol: ADMIN ve todo con 4 filtros, RECEPCION ve solo sus propias anulaciones, ENTRENADOR no accede.

**Architecture:** Lectura directa de `auditoria` + un join a `personal`, sin joins por entidad (Approach A del spec). Las ventas mixtas (varias filas de `auditoria` por una sola acción de anular, por `id_grupo_venta`) se agrupan en SQL con una CTE, siguiendo el mismo patrón ya usado en `listarVentasAgrupadas.js` y `movimientosUnificados.js`. El scoping por rol ocurre siempre en el servidor, nunca solo en el cliente.

**Tech Stack:** Next.js API routes (JS), Sequelize + `sequelize.query` crudo (Postgres JSONB), React/TSX en el dashboard, Vitest para las pruebas de integración (sin entorno jsdom en este repo: no hay pruebas automatizadas de componentes React, solo de rutas API / funciones de librería — igual que el resto del repo).

**Spec:** `docs/superpowers/specs/2026-11-29-auditoria-design.md`

## Global Constraints

- Solo ADMIN y RECEPCION pueden ver `/dashboard/auditoria`; ENTRENADOR no tiene entrada de sidebar ni acceso a la ruta ni al endpoint.
- RECEPCION pasa a poder **anular** `pagos`, `ventas` e `inscripciones` (no `asistencias` ni `caja`), porque sin eso nunca generaría una fila propia en `auditoria`.
- El scoping de RECEPCION (`id_personal = su propio id`) se fuerza siempre en el servidor con `payload.id_personal` del JWT verificado; un `usuario` que RECEPCION mande en la query se ignora.
- Un usuario con ambos roles (ADMIN y RECEPCION) recibe la vista ADMIN completa — mismo criterio que ya usa `rolPrincipal()` para el sidebar.
- Solo `pagos`, `ventas` y `movimientos_caja` tienen jornada; el filtro de jornada nunca debe romper la consulta para `registro_membresias`/`asistencias`, solo no matchear nada.
- Un parámetro de filtro que no se puede interpretar (fecha mal formada, id no numérico, tipo de entidad desconocido) no debe producir un 500 de Postgres: debe comportarse como un filtro que no matchea nada (mismo truco que `construirFiltrosHistorial` en `jornadas-caja/route.js`).
- No se toca el trigger `fn_auditar_anulacion` ni se agregan nuevos eventos de auditoría (CREAR/EDITAR/REACTIVAR/CERRAR quedan fuera de alcance).

## Review Focus

- Anular una venta mixta (2+ líneas, mismo `id_grupo_venta`) debe aparecer como **una sola** fila agrupada con el monto sumado, y la paginación (`total`, `limit`) debe contar grupos lógicos, no filas físicas de `auditoria` — igual que ya se exige para `listarVentasAgrupadas`.
- Un filtro con formato inválido (fecha que no matchea `YYYY-MM-DD`, `usuario`/`id_jornada` no numérico, `entidad` fuera de la lista conocida) debe devolver una lista vacía con 200, nunca un 500.
- Filtrar por `id_jornada` cuando el tipo de entidad no tiene jornada (`registro_membresias`, `asistencias`) no debe romper la consulta: simplemente esas filas no matchean.
- RECEPCION que manda `usuario=<otro id>` en la query sigue viendo solo sus propias filas (el servidor ignora ese parámetro para su rol).
- Un token con roles `['ADMIN', 'RECEPCION']` recibe la vista ADMIN completa (filtros libres, todas las filas), no la vista acotada de RECEPCION.

---

## File Structure

- `src/lib/auth/permisos.js` — **modificar**: ampliar `anular` de `pagos`/`ventas`/`inscripciones` a `[ADMIN, RECEPCION]`; nuevo módulo `auditoria: { ver: [ADMIN, RECEPCION] }`; nueva entrada en `MODULO_POR_RUTA`; nueva entrada de sidebar en `SIDEBAR_POR_ROL[ADMIN]` y `SIDEBAR_POR_ROL[RECEPCION]`.
- `src/lib/auditoriaEntidades.js` — **crear**: mapa de etiquetas legibles por tipo de entidad (whitelist también usada para validar el filtro `entidad`).
- `src/lib/db/models/auditoria.js` — **crear**: modelo Sequelize de la tabla `auditoria` (uso: limpieza en tests; el listado usa SQL crudo).
- `src/lib/db/models/index.js` — **modificar**: registrar `Auditoria` + `Auditoria.belongsTo(Personal, { foreignKey: 'id_personal', as: 'personal' })`.
- `src/lib/db/listarAuditoria.js` — **crear**: función de listado (SQL crudo, filtros, scoping por rol, agrupación de ventas mixtas).
- `src/app/api/auditoria/route.js` — **crear**: `GET` único, resuelve el rol efectivo y llama a `listarAuditoria`.
- `src/app/dashboard/auditoria/page.tsx` — **crear**: wrapper delgado (mismo patrón que `ventas/page.tsx`).
- `src/app/dashboard/auditoria/AuditoriaPageClient.tsx` — **crear**: pantalla (filtros + tabla + modal de detalle).
- `tests/pagos.test.ts` — **modificar**: el test de la línea 317 (`403 para RECEPCION`) pasa a esperar 200, porque RECEPCION ya puede anular pagos.
- `tests/helpers/auditoria.ts` — **crear**: helper de limpieza de filas de `auditoria` creadas en pruebas (no hay cascada por FK: `id_entidad` es un entero genérico).
- `tests/auditoria.test.ts` — **crear**: pruebas de `listarAuditoria` y de `GET /api/auditoria`.

---

### Task 1: Permisos — RECEPCION puede anular pagos/ventas/inscripciones; módulo y ruta de `auditoria`

**Files:**
- Modify: `src/lib/auth/permisos.js`
- Modify: `tests/pagos.test.ts:317-333`
- Test: `tests/pagos.test.ts`, más un `describe` nuevo en `tests/auditoria.test.ts` (ver Interfaces)

**Interfaces:**
- Consumes: nada nuevo (solo cambia datos del módulo existente).
- Produces: `PERMISOS.auditoria = { ver: [ADMIN, RECEPCION] }`; `PERMISOS.pagos.anular`, `PERMISOS.ventas.anular`, `PERMISOS.inscripciones.anular` ahora incluyen `RECEPCION`; `moduloDeRuta('/dashboard/auditoria') === 'auditoria'`; `SIDEBAR_POR_ROL[ADMIN]` y `SIDEBAR_POR_ROL[RECEPCION]` incluyen `{ href: '/dashboard/auditoria', label: 'Auditoría' }`. Las tareas siguientes importan `tienePermiso`/`exigirPermiso` sin cambios de firma.

- [ ] **Step 1: Actualizar el test que queda obsoleto por el cambio de permiso**

En `tests/pagos.test.ts`, el test `'403 para RECEPCION (exigirRol admite solo ADMIN)'` (línea 317) asume que solo ADMIN puede anular pagos. Reemplazarlo por:

```ts
it('200 para RECEPCION (ahora puede anular pagos)', async () => {
  const token = await tokenPara(['ADMIN'], ID_ADMIN);
  const { id_jornada } = await abrirJornadaDePrueba(token, 0);
  try {
    const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
    const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 40, canal_cobro: 'QR' }))).json();
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_ADMIN);

    const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
    const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, tokenRecepcion, { motivo: 'test' }), {
      params: Promise.resolve({ id: String(creado.id_pago) }),
    });
    expect(res.status).toBe(200);
  } finally {
    await cerrarJornada(id_jornada, token);
  }
});
```

- [ ] **Step 2: Correr el archivo para confirmar que falla en el assert de status (200 esperado, 403 actual)**

Run: `npx vitest run tests/pagos.test.ts -t "200 para RECEPCION"`
Expected: FAIL — `expected 403 to be 200`

- [ ] **Step 3: Ampliar los permisos de anulación y agregar el módulo/ruta/sidebar de auditoría en `src/lib/auth/permisos.js`**

Cambiar:
```js
inscripciones: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
pagos: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
ventas: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
```
(`caja` y `asistencias` quedan exactamente como están — anular solo ADMIN.)

Agregar al objeto `PERMISOS`:
```js
auditoria: { ver: [ADMIN, RECEPCION] },
```

Agregar a `MODULO_POR_RUTA` (junto a las demás entradas):
```js
{ prefijo: '/dashboard/auditoria', modulo: 'auditoria' },
```

Agregar `{ href: '/dashboard/auditoria', label: 'Auditoría' }` dentro del grupo "FINANZAS Y OPERACIONES" de `SIDEBAR_POR_ROL[ADMIN]`, y dentro del grupo "OPERACIONES" de `SIDEBAR_POR_ROL[RECEPCION]`. No se toca `SIDEBAR_POR_ROL[ENTRENADOR]`.

- [ ] **Step 4: Correr el archivo de pagos y confirmar que pasa**

Run: `npx vitest run tests/pagos.test.ts`
Expected: PASS (todos los tests del archivo, incluido el nuevo)

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth/permisos.js tests/pagos.test.ts
git commit -m "feat: permitir que RECEPCION anule pagos/ventas/inscripciones y agregar módulo auditoria" -m "Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: Modelo `Auditoria` + `listarAuditoria` (filtros, scoping por rol, agrupación de ventas mixtas)

**Files:**
- Create: `src/lib/auditoriaEntidades.js`
- Create: `src/lib/db/models/auditoria.js`
- Modify: `src/lib/db/models/index.js`
- Create: `src/lib/db/listarAuditoria.js`
- Create: `tests/helpers/auditoria.ts`
- Test: `tests/auditoria.test.ts`

**Interfaces:**
- Consumes: `sequelize` (`src/lib/db/sequelize.js`, default export), `Personal`/`Pago`/`Venta`/`RegistroMembresia`/`Asistencia`/`MovimientoCaja` (`src/lib/db/models`), helpers de prueba existentes (`tests/helpers/auth.ts` → `tokenPara`, `tests/helpers/jornada.ts` → `abrirJornadaDePrueba`, `tests/helpers/registro.ts` → `crearRegistroDePrueba`/`limpiarRegistrosDePrueba`, `tests/helpers/venta.ts` → `registrarIdsVentaDePrueba`/`limpiarVentasDePrueba`, `tests/helpers/producto.ts` → `crearProductoDePrueba`/`limpiarProductosDePrueba`).
- Produces:
  - `ENTIDADES_AUDITORIA: Record<string, string>` en `src/lib/auditoriaEntidades.js`, con claves exactas `'pagos' | 'ventas' | 'registro_membresias' | 'asistencias' | 'movimientos_caja'`.
  - `Auditoria` (modelo Sequelize, columnas 1:1 con la tabla `auditoria`), exportado desde `src/lib/db/models/index.js`.
  - `listarAuditoria({ page, limit, idPersonal, entidad, desde, hasta, idJornada }): Promise<{ data, total, page, limit }>` en `src/lib/db/listarAuditoria.js`, donde cada fila de `data` tiene la forma:
    ```ts
    {
      id_auditoria: number,
      entidad: string,
      id_personal: number,
      personal_nombre: string,
      motivo: string,
      fecha_hora: string,
      monto: string | null,
      id_jornada: number | null,
      detalle: Array<{ id_auditoria: number, id_entidad: number, datos_anteriores: object, datos_nuevos: object }>,
    }
    ```
    (`detalle.length > 1` ⇔ fila agrupada de venta mixta.)
  - `limpiarAuditoriaDePrueba(entidad: string, idsEntidad: number[]): Promise<void>` en `tests/helpers/auditoria.ts`.

- [ ] **Step 1: Crear el mapa de etiquetas**

`src/lib/auditoriaEntidades.js`:
```js
// Mismos nombres de tabla que usa el trigger `fn_auditar_anulacion`
// (TG_TABLE_NAME) al insertar en `auditoria`. Única lista: la usan el
// filtro del listado (whitelist) y la pantalla (etiquetas/select).
export const ENTIDADES_AUDITORIA = {
  pagos: 'Pago',
  ventas: 'Venta',
  registro_membresias: 'Inscripción',
  asistencias: 'Asistencia',
  movimientos_caja: 'Movimiento de caja',
};
```

- [ ] **Step 2: Crear el modelo `Auditoria` y registrarlo**

`src/lib/db/models/auditoria.js`, siguiendo el patrón de `pago.js` (`timestamps: false`), con columnas: `id_auditoria` (PK, autoIncrement), `entidad` (STRING), `id_entidad` (INTEGER), `accion` (STRING), `id_personal` (INTEGER), `motivo` (TEXT), `datos_anteriores` (JSONB), `datos_nuevos` (JSONB), `fecha_hora` (DATE).

En `src/lib/db/models/index.js`: importar `Auditoria`, agregar
```js
if (!Auditoria.associations.personal) {
  Auditoria.belongsTo(Personal, { foreignKey: 'id_personal', as: 'personal' });
}
```
y exportarlo junto a los demás modelos.

- [ ] **Step 3: Crear el helper de limpieza de pruebas**

`tests/helpers/auditoria.ts`:
```ts
import { Auditoria } from '@/lib/db/models';

export async function limpiarAuditoriaDePrueba(entidad: string, idsEntidad: number[]): Promise<void> {
  if (idsEntidad.length === 0) return;
  await Auditoria.destroy({ where: { entidad, id_entidad: idsEntidad } });
}
```

- [ ] **Step 4: Escribir las pruebas de `listarAuditoria` (fallando)**

`tests/auditoria.test.ts` — construir sobre el patrón de `tests/listarVentasAgrupadas.test.ts` (mismos helpers de jornada/producto/venta, `ID_ADMIN = 2`, `ID_RECEPCION = 3`). Casos:

```ts
it('agrupa una venta mixta anulada en una sola fila, con el monto sumado', async () => {
  // crear venta mixta (2 líneas, mismo id_grupo_venta) dentro de una jornada,
  // anular la línea primaria vía PATCH /api/ventas/[id]/anular,
  // listarAuditoria({ entidad: 'ventas' }) debe devolver 1 fila con
  // detalle.length === 2 y Number(monto) === suma de ambas líneas.
});

it('pagina por grupo lógico de auditoría, no por fila física', async () => {
  // 2 anulaciones de venta mixta (2 líneas cada una) + 1 venta simple anulada
  // => listarAuditoria({ entidad: 'ventas', limit: 2 }).total === 3,
  // data.length === 2.
});

it('filtra por id_jornada y excluye entidades sin jornada sin romper la consulta', async () => {
  // anular un pago de la jornada A (tiene id_jornada) y una inscripción
  // (registro_membresias, sin id_jornada) => listarAuditoria({ idJornada: A })
  // devuelve solo la fila del pago.
});

it('un filtro inválido (fecha mal formada, usuario/jornada no numérico, entidad desconocida) no rompe la consulta', async () => {
  // listarAuditoria({ desde: 'no-es-fecha' }) y listarAuditoria({ idPersonal: 'abc' })
  // y listarAuditoria({ idJornada: 'abc' }) y listarAuditoria({ entidad: 'no_existe' })
  // devuelven { data: [], total: 0 }, no lanzan.
});

it('idPersonal filtra solo las anulaciones de ese personal', async () => {
  // anular un pago como ID_ADMIN y otro como ID_RECEPCION (ambos ya pueden
  // anular pagos tras la Task 1) => listarAuditoria({ idPersonal: ID_RECEPCION })
  // solo trae la del ID_RECEPCION.
});
```

Usar `limpiarAuditoriaDePrueba('ventas', idsVenta)` / `('pagos', idsPago)` / `('registro_membresias', idsRegistro)` en un `afterAll`, junto con los helpers de limpieza ya existentes de cada entidad.

- [ ] **Step 5: Correr las pruebas para verificar que fallan**

Run: `npx vitest run tests/auditoria.test.ts`
Expected: FAIL — `Cannot find module '@/lib/db/listarAuditoria'`

- [ ] **Step 6: Implementar `listarAuditoria` en `src/lib/db/listarAuditoria.js`**

Mismo criterio de validación de filtros inválidos que `construirFiltrosHistorial` (`src/app/api/jornadas-caja/route.js`): un valor que no se puede interpretar se convierte en un filtro imposible, nunca llega a Postgres como un valor roto.

```js
import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';
import { ENTIDADES_AUDITORIA } from '../auditoriaEntidades';

const FECHA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_LA_PAZ = '-04:00'; // America/La_Paz no tiene horario de verano

const BASE_CTE = `
  WITH filtrado AS (
    SELECT a.id_auditoria, a.entidad, a.id_entidad, a.id_personal, a.motivo,
           a.datos_anteriores, a.datos_nuevos, a.fecha_hora,
           pe.nombre || ' ' || pe.apellido AS personal_nombre,
           (a.datos_nuevos->>'id_jornada')::int AS id_jornada,
           COALESCE(a.datos_nuevos->>'monto', a.datos_nuevos->>'total', a.datos_nuevos->>'precio')::numeric AS monto,
           a.datos_nuevos->>'id_grupo_venta' AS id_grupo_venta
      FROM auditoria a
      JOIN personal pe ON pe.id_personal = a.id_personal
     WHERE a.accion = 'ANULAR'
       AND (:idPersonal::int IS NULL OR a.id_personal = :idPersonal)
       AND (:entidad::text IS NULL OR a.entidad = :entidad)
       AND (:idJornada::int IS NULL OR (a.datos_nuevos->>'id_jornada')::int = :idJornada)
       AND (:desde::timestamptz IS NULL OR a.fecha_hora >= :desde)
       AND (:hasta::timestamptz IS NULL OR a.fecha_hora <= :hasta)
  ),
  agrupado AS (
    SELECT COALESCE(id_grupo_venta, id_auditoria::text) AS grupo_key,
           MIN(id_auditoria) AS id_auditoria,
           MAX(entidad) AS entidad,
           MAX(id_personal) AS id_personal,
           MAX(personal_nombre) AS personal_nombre,
           MAX(motivo) AS motivo,
           MIN(fecha_hora) AS fecha_hora,
           SUM(monto) AS monto,
           MAX(id_jornada) AS id_jornada,
           json_agg(json_build_object(
             'id_auditoria', id_auditoria, 'id_entidad', id_entidad,
             'datos_anteriores', datos_anteriores, 'datos_nuevos', datos_nuevos
           ) ORDER BY id_auditoria) AS detalle
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarAuditoria({ page, limit, idPersonal, entidad, desde, hasta, idJornada } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  // Un filtro que no se puede interpretar nunca llega a Postgres como un
  // valor roto: se convierte en un valor que no matchea nada (-1, entidad
  // inválida), para que la respuesta sea una lista vacía, no un 500.
  const idPersonalValido = idPersonal != null && /^\d+$/.test(String(idPersonal)) ? Number(idPersonal) : (idPersonal != null ? -1 : null);
  const idJornadaValido = idJornada != null && /^\d+$/.test(String(idJornada)) ? Number(idJornada) : (idJornada != null ? -1 : null);
  const entidadValida = entidad != null ? (Object.keys(ENTIDADES_AUDITORIA).includes(entidad) ? entidad : '__invalido__') : null;
  const desdeValida = desde && FECHA_VALIDA.test(desde) ? new Date(`${desde}T00:00:00.000${OFFSET_LA_PAZ}`) : (desde ? new Date(NaN) : null);
  const hastaValida = hasta && FECHA_VALIDA.test(hasta) ? new Date(`${hasta}T23:59:59.999${OFFSET_LA_PAZ}`) : (hasta ? new Date(NaN) : null);

  const replacements = {
    idPersonal: idPersonalValido,
    entidad: entidadValida,
    idJornada: idJornadaValido,
    desde: desdeValida && !Number.isNaN(desdeValida.getTime()) ? desdeValida : (desde ? new Date(8640000000000000) : null),
    hasta: hastaValida && !Number.isNaN(hastaValida.getTime()) ? hastaValida : (hasta ? new Date(-8640000000000000) : null),
    limit: tamano,
    offset: (pagina - 1) * tamano,
  };

  const filas = await sequelize.query(
    `${BASE_CTE} SELECT * FROM agrupado ORDER BY fecha_hora DESC, grupo_key DESC LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );
  const [{ total }] = await sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM agrupado`, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    data: filas.map((f) => ({
      id_auditoria: f.id_auditoria,
      entidad: f.entidad,
      id_personal: f.id_personal,
      personal_nombre: f.personal_nombre,
      motivo: f.motivo,
      fecha_hora: f.fecha_hora,
      monto: f.monto,
      id_jornada: f.id_jornada,
      detalle: f.detalle,
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
```

Nota sobre el paso de fecha inválida: una `Date(NaN)` pasada como replacement de `timestamptz` rompe la query igual que antes — por eso se la sustituye por un límite fuera de cualquier rango real (`8640000000000000`/`-8640000000000000` ms, los extremos de `Date` en JS) en vez de dejar pasar `Invalid Date`. Mantiene el mismo principio que `construirFiltrosHistorial` (nunca un valor roto a Postgres) sin necesitar una columna sentinela.

- [ ] **Step 7: Correr las pruebas y confirmar que pasan**

Run: `npx vitest run tests/auditoria.test.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add src/lib/auditoriaEntidades.js src/lib/db/models/auditoria.js src/lib/db/models/index.js src/lib/db/listarAuditoria.js tests/helpers/auditoria.ts tests/auditoria.test.ts
git commit -m "feat: agregar modelo Auditoria y listarAuditoria con filtros, scoping y agrupación de ventas mixtas" -m "Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 3: Endpoint `GET /api/auditoria`

**Files:**
- Create: `src/app/api/auditoria/route.js`
- Test: `tests/auditoria.test.ts` (añadir un `describe` nuevo al archivo de la Task 2)

**Interfaces:**
- Consumes: `verificarAuthPersonal`, `exigirPermiso` (`src/lib/auth/personalAuth.js`); `listarAuditoria` (Task 2).
- Produces: `GET /api/auditoria` — responde `{ data, total, page, limit }` (forma de `listarAuditoria`) o la respuesta 403 de `exigirPermiso`.

- [ ] **Step 1: Escribir las pruebas de la ruta (fallando)**

Añadir a `tests/auditoria.test.ts`:
```ts
describe('GET /api/auditoria', () => {
  it('403 para ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await auditoriaGET(new Request('http://localhost/api/auditoria', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(403);
  });

  it('ADMIN puede filtrar por usuario; RECEPCION no puede anular ese filtro y solo ve sus propias filas', async () => {
    // anular un pago como ID_ADMIN y otro como ID_RECEPCION;
    // GET con token RECEPCION y ?usuario=<ID_ADMIN> en la query:
    // todas las filas devueltas tienen id_personal === ID_RECEPCION
    // (el filtro de usuario se ignoró).
    // GET con token ADMIN y ?usuario=<ID_RECEPCION>: solo trae la de RECEPCION.
  });

  it('200 para un token con roles ["ADMIN","RECEPCION"]: vista ADMIN completa', async () => {
    // anular un pago como ID_RECEPCION; pedir con un token que tiene ambos
    // roles y SIN filtro de usuario -> la fila de ID_RECEPCION aparece
    // (si estuviera escopeado a RECEPCION por error, igual aparecería porque
    // el id_personal del token es el mismo; la prueba real está en que un
    // ?usuario=<otro id distinto> SÍ filtra, cosa que no pasaría si el
    // código tratara este token como RECEPCION-forzado sin mirar el query).
  });
});
```

- [ ] **Step 2: Correr para verificar que falla**

Run: `npx vitest run tests/auditoria.test.ts -t "GET /api/auditoria"`
Expected: FAIL — `Cannot find module '@/app/api/auditoria/route'`

- [ ] **Step 3: Implementar `src/app/api/auditoria/route.js`**

```js
import { NextResponse } from 'next/server';
import { listarAuditoria } from '@/lib/db/listarAuditoria';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'auditoria', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const esAdmin = (payload.roles || []).includes('ADMIN');

  const resultado = await listarAuditoria({
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    idPersonal: esAdmin ? searchParams.get('usuario') : payload.id_personal,
    entidad: searchParams.get('entidad'),
    desde: searchParams.get('desde'),
    hasta: searchParams.get('hasta'),
    idJornada: searchParams.get('id_jornada'),
  });
  return NextResponse.json(resultado);
}
```

- [ ] **Step 4: Correr todas las pruebas de auditoría y confirmar que pasan**

Run: `npx vitest run tests/auditoria.test.ts`
Expected: PASS

- [ ] **Step 5: Correr la suite completa para asegurar que no se rompió nada más**

Run: `npm test`
Expected: PASS (todos los archivos, incluido `tests/pagos.test.ts` modificado en la Task 1)

- [ ] **Step 6: Commit**

```bash
git add src/app/api/auditoria/route.js tests/auditoria.test.ts
git commit -m "feat: agregar GET /api/auditoria con scoping por rol" -m "Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 4: Pantalla `/dashboard/auditoria`

**Files:**
- Create: `src/app/dashboard/auditoria/page.tsx`
- Create: `src/app/dashboard/auditoria/AuditoriaPageClient.tsx`

**Interfaces:**
- Consumes: `api` (`src/utils/api.ts`); `usePersonal` (`src/app/dashboard/DashboardShell.tsx`); `ENTIDADES_AUDITORIA` (Task 2); `DataTable`/`Columna` (`src/components/ui/DataTable.tsx`); `Pagination` (`src/components/ui/Pagination.tsx`); `Modal` (`src/components/ui/Modal.tsx`); `FormField`/`inputClass` (`src/components/ui/FormField.tsx`); `RowActionButton`/`IconEye` (`src/components/ui/RowActionButton.tsx`, `src/components/ui/icons.tsx`); respuesta de `GET /api/auditoria` (Task 3); `GET /api/personal` y `GET /api/jornadas-caja` (ya existentes, para los selects de usuario y jornada).
- Produces: ruta `/dashboard/auditoria`, sin interfaz consumida por otras tareas.

No hay infraestructura de pruebas de componentes React en este repo (vitest corre en `environment: 'node'`, sin jsdom ni Testing Library — ver `vitest.config.ts`); esta tarea se verifica a mano en el navegador, no con un test automatizado.

- [ ] **Step 1: Crear el wrapper de página**

`src/app/dashboard/auditoria/page.tsx`, idéntico en forma a `src/app/dashboard/ventas/page.tsx`:
```tsx
export const instant = false;

import AuditoriaPageClient from './AuditoriaPageClient';

export default function Page() {
  return <AuditoriaPageClient />;
}
```

- [ ] **Step 2: Implementar `AuditoriaPageClient.tsx`**

Fetch manual en `useEffect` (no `useCrudResource`: esta vista es de solo lectura con filtros propios), siguiendo el patrón de estado/efecto de `PanelCierre.tsx`.

Comportamiento exacto por rol (vía `usePersonal().roles`, con `esAdmin = roles.includes('ADMIN')` — mismo criterio que el servidor en la Task 3):
- Encabezado: "Auditoría" si `esAdmin`, "Tus anulaciones" si no.
- Filtros visibles: `esAdmin` muestra 4 controles — select de usuario (carga `GET /api/personal?limit=100`, value → query param `usuario`), select de tipo (`Object.entries(ENTIDADES_AUDITORIA)`, value → query param `entidad`), dos inputs `type="date"` (desde/hasta), select de jornada (carga `GET /api/jornadas-caja?limit=100`, value → query param `id_jornada`, `disabled` cuando el tipo elegido es `registro_membresias` o `asistencias`). RECEPCION solo ve el select de tipo y los dos inputs de fecha (sin usuario, sin jornada).
- Tabla (`DataTable<FilaAuditoria>`), columnas: Fecha (`fecha_hora` con `toLocaleString('es-BO')`), Tipo (`ENTIDADES_AUDITORIA[fila.entidad]`, con un sufijo "(2 líneas)" cuando `fila.detalle.length > 1`), Motivo, Quién anuló (`fila.personal_nombre`, **columna omitida por completo cuando no es `esAdmin`**), Monto (`fila.monto == null ? '—' : Number(fila.monto).toFixed(2)`), Jornada (`fila.id_jornada ?? '—'`), acción "Ver detalle" (`RowActionButton` con `IconEye`) que abre un `Modal` mostrando, por cada elemento de `fila.detalle`, el `id_entidad` y un bloque `<pre>` con `JSON.stringify({ antes: d.datos_anteriores, despues: d.datos_nuevos }, null, 2)`.
- `Pagination` igual que las demás pantallas (`page`, `limit` fijo en 20, `total`, `onPageChange`).
- Cambiar cualquier filtro resetea `page` a 1 antes de recargar (mismo criterio que `buscar()` en `useCrudResource`).

- [ ] **Step 3: Verificar que el proyecto compila**

Run: `npm run build`
Expected: compila sin errores de TypeScript ni de ESLint en los dos archivos nuevos.

- [ ] **Step 4: Verificación manual en el navegador**

Levantar el servidor de desarrollo (`npm run dev`), iniciar sesión como un usuario ADMIN de prueba y como uno RECEPCION, y para cada uno:
1. Confirmar que "Auditoría" aparece en el sidebar (y no aparece para un usuario solo ENTRENADOR).
2. Anular un pago y una venta mixta desde sus pantallas normales, y confirmar que ambas aparecen en `/dashboard/auditoria` (la venta mixta como una sola fila con "(2 líneas)").
3. Como ADMIN: probar los 4 filtros (usuario, tipo, rango de fechas, jornada) y confirmar que la lista se acota como se espera, y que elegir tipo "Inscripción" deshabilita el select de jornada.
4. Como RECEPCION: confirmar que solo aparecen las propias anulaciones, que no hay columna "Quién anuló" ni selects de usuario/jornada, y que el encabezado dice "Tus anulaciones".
5. Abrir "Ver detalle" en una fila y confirmar que el JSON antes/después se lee con claridad.

- [ ] **Step 5: Commit**

```bash
git add src/app/dashboard/auditoria/page.tsx src/app/dashboard/auditoria/AuditoriaPageClient.tsx
git commit -m "feat: agregar pantalla de Auditoría al dashboard" -m "Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```
