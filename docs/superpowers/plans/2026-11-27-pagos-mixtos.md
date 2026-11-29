# Pagos Mixtos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Estado (2026-11-29):** Las 4 tareas (listado agrupado, creación mixta,
> anulación en cascada con bloqueo de filas, UI de Pagos) ya estaban
> implementadas y commiteadas en la rama `worktree-pagos-mixtos`, generada
> en una sesión anterior. Esta sesión mergeó esa rama a `main` (commit
> `f515f6b`), resolvió el conflicto con el RBAC agregado después en main
> (`d502924`) y ajustó un test que asumía "sin restricción de rol" en
> `GET /api/pagos`. Suite completa: 28 archivos / 124 tests, verde.

**Goal:** Let a cashier split a membership payment across several `canal_cobro` lines (e.g. 100 Bs efectivo + 50 Bs tarjeta) as one logical "pago mixto", stored as several `pagos` rows sharing `id_grupo_pago`, listed/paginated as a single operation, and anulado as a single operation.

**Architecture:** Reuse the existing `pagos.id_grupo_pago` UUID column (already in the schema, unused). A new SQL-CTE-based helper (`src/lib/db/listarPagosAgrupados.js`) groups rows by `COALESCE(id_grupo_pago::text, id_pago::text)` for correct DB-level pagination, following the raw-SQL pattern already used in `src/lib/db/movimientosUnificados.js`. `POST /api/pagos` gains an optional `lineas` array (mixed path, transactional `bulkCreate`); the legacy single `monto`/`canal_cobro` payload keeps working unchanged. `PATCH /api/pagos/[id]/anular` cascades to every row sharing the same `id_grupo_pago` inside one transaction, locking the group's rows (`SELECT ... FOR UPDATE`) before deciding whether to proceed, so two concurrent anulaciones on the same group can't both succeed. The frontend adds a "Pago mixto" checkbox with dynamic lines to the existing modal, and renders a grouped row with an expandable per-channel breakdown in the table.

**Tech Stack:** Next.js API routes, Sequelize (raw `sequelize.query` for the grouped listing, `sequelize.transaction` + row locks for writes), Postgres, React/TypeScript client components, Vitest for integration tests (no component-test infra exists in this repo — frontend changes are verified manually in the dev server, matching project convention).

**Spec:** `docs/superpowers/specs/2026-11-27-pagos-mixtos-design.md`

## Global Constraints

- Mixed-payment creation runs inside one `sequelize.transaction`; any failed line rolls back the whole payment.
- The listing must group by logical operation **in SQL**, not by re-grouping an already-paginated page in JS — `src/lib/db/listarPaginado.js` (the generic paginator used by every other module) stays untouched.
- Every monto/canal in a mixed payment is validated server-side (`canal_cobro` ∈ `CANALES_COBRO`, `monto > 0`); the frontend's total is never trusted. A mixed payment requires at least 2 líneas.
- Anulando any line of a group anulates every line of that `id_grupo_pago` in one transaction, with identical `motivo_anulacion`/`anulado_por`/`anulado_at`. The group's rows are locked (`lock: t.LOCK.UPDATE`) and re-checked for `anulado` after the lock is acquired, before writing — so a concurrent anulación on the same group either waits and then 404s (already anulado), or 404s immediately if it loses the race. An already-anulado line still returns 404, unchanged.
- Existing validations stay exactly as they are: jornada de caja abierta (`trg_pagos_jornada`), `exigirPermiso(payload, 'pagos', '<ver|crear|anular>')`, `registro_membresias` must exist and not be anulado.
- A single-line payment (`POST /api/pagos` without `lineas`) behaves and responds exactly as it does today — no breaking change for that path.
- `ventas` is out of scope; nothing in that module changes.
- No structural database changes (the feature reuses the existing `id_grupo_pago` column and triggers as-is).

## Review Focus

- A mixed payload with only 1 línea, or with a línea whose `monto <= 0` / invalid `canal_cobro`, must be rejected with 400 and create zero rows (no partial insert) — covered in Task 2.
- A page boundary must never split one logical pago mixto across two pages of the listing, since pagination now groups in SQL rather than counting physical rows — covered in Task 1.
- Anular cascades only within the same `id_grupo_pago`; a sibling group's pagos must remain untouched — covered in Task 3.
- Two concurrent anulación requests on the same group must not both succeed (no double audit event, no inconsistent partial state) — covered in Task 3.
- `GET /api/pagos` and `PATCH /api/pagos/[id]/anular` must still enforce `exigirPermiso` (403 for a role without `ver`/`anular`) after the rewrite — covered in Tasks 1 and 3.

---

## Task 1: Grouped payment listing (helper + GET route)

**Files:**
- Create: `src/lib/db/listarPagosAgrupados.js`
- Create: `tests/helpers/registro.ts`
- Modify: `src/app/api/pagos/route.js:1-51` (GET handler + imports only; POST untouched in this task)
- Test: `tests/listarPagosAgrupados.test.ts`

**Interfaces:**
- Produces: `listarPagosAgrupados({ page, limit, q, idJornada }) => Promise<{ data: PagoAgrupado[], total: number, page: number, limit: number }>` where
  `PagoAgrupado = { grupo_key: string, id_grupo_pago: string | null, fecha_pago: string, monto_total: string, anulado: boolean, registro: { id_registro: number, cliente: { nombre: string, apellido: string, telefono: string }, membresia: { nombre: string } }, lineas: { id_pago: number, canal_cobro: string, monto: string, anulado: boolean, observaciones: string | null }[] }`.
- Produces: `crearRegistroDePrueba(idPersonal: number) => Promise<{ id_registro: number }>` in `tests/helpers/registro.ts` (creates a `Cliente`, a `Membresia`, and a `RegistroMembresia` directly via the Sequelize models, mirroring how `tests/movimientosUnificados.test.ts` creates a `Venta` directly rather than going through an API route).
- Consumes: `tests/helpers/auth.ts#tokenPara`, `tests/helpers/jornada.ts#abrirJornadaDePrueba` (existing).

- [x] **Step 1: Write `crearRegistroDePrueba`**

```ts
// tests/helpers/registro.ts
import { Cliente, Membresia, RegistroMembresia } from '@/lib/db/models';

export async function crearRegistroDePrueba(idPersonal: number): Promise<{ id_registro: number }> {
  const cliente = await Cliente.create({
    nombre: 'Test', apellido: `Cliente-${Date.now()}`, telefono: '70000000', activo: true, registrado_por: idPersonal,
  });
  const membresia = await Membresia.create({ nombre: 'Plan de prueba', duracion_dias: 30, precio: 100, activo: true });
  const registro = await RegistroMembresia.create({
    id_cliente: cliente.get('id_cliente'), id_membresia: membresia.get('id_membresia'), registrado_por: idPersonal,
  });
  return { id_registro: registro.get('id_registro') as number };
}
```

- [x] **Step 2: Write the failing tests for `listarPagosAgrupados`**

```ts
// tests/listarPagosAgrupados.test.ts
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'crypto';
import { listarPagosAgrupados } from '@/lib/db/listarPagosAgrupados';
import { Pago } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba } from './helpers/registro';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ efectivo_contado: 999999 }),
    }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('listarPagosAgrupados', () => {
  it('groups lines sharing id_grupo_pago into a single logical row', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const grupo = randomUUID();
      await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 100, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });
      await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 50, canal_cobro: 'TARJETA', id_personal: ID_ADMIN, anulado: false });
      await Pago.create({ id_registro, id_jornada, monto: 30, canal_cobro: 'QR', id_personal: ID_ADMIN, anulado: false });

      const { data, total } = await listarPagosAgrupados({ idJornada: id_jornada });

      expect(total).toBe(2);
      const mixto = data.find((p) => p.lineas.length === 2)!;
      expect(Number(mixto.monto_total)).toBe(150);
      expect(mixto.id_grupo_pago).toBe(grupo);
      expect(mixto.anulado).toBe(false);
      const simple = data.find((p) => p.lineas.length === 1)!;
      expect(Number(simple.monto_total)).toBe(30);
      expect(simple.id_grupo_pago).toBeNull();
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('paginates by logical group, not by physical row (no group split across a page boundary)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      for (let i = 0; i < 3; i++) {
        const grupo = randomUUID();
        await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 10, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });
        await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 20, canal_cobro: 'TARJETA', id_personal: ID_ADMIN, anulado: false });
      }

      const { data, total } = await listarPagosAgrupados({ idJornada: id_jornada, page: 1, limit: 2 });

      expect(total).toBe(3);
      expect(data).toHaveLength(2);
      expect(data.every((p) => p.lineas.length === 2)).toBe(true);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('q filters by cliente nombre/apellido/telefono and can match zero groups', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      await Pago.create({ id_registro, id_jornada, monto: 10, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });

      const sinMatch = await listarPagosAgrupados({ idJornada: id_jornada, q: 'nadie-coincide-xyz' });
      expect(sinMatch.total).toBe(0);

      const conMatch = await listarPagosAgrupados({ idJornada: id_jornada, q: 'Test' });
      expect(conMatch.total).toBe(1);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});
```

- [x] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/listarPagosAgrupados.test.ts`
Expected: FAIL — `Cannot find module '@/lib/db/listarPagosAgrupados'` (and `./helpers/registro`).

- [x] **Step 4: Implement `listarPagosAgrupados` in `src/lib/db/listarPagosAgrupados.js`**

Follow the exact structure of `src/lib/db/movimientosUnificados.js`: a `BASE_CTE` template string reused by both the page query and the count query, named replacements, `QueryTypes.SELECT`.

```js
import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

const BASE_CTE = `
  WITH filtrado AS (
    SELECT p.id_pago, p.id_grupo_pago, p.monto, p.canal_cobro, p.fecha_pago,
           p.observaciones, p.anulado, r.id_registro AS reg_id_registro,
           c.nombre AS cliente_nombre, c.apellido AS cliente_apellido, c.telefono AS cliente_telefono,
           m.nombre AS membresia_nombre
      FROM pagos p
      JOIN registro_membresias r ON r.id_registro = p.id_registro
      JOIN clientes c ON c.id_cliente = r.id_cliente
      JOIN membresias m ON m.id_membresia = r.id_membresia
     WHERE (:idJornada::int IS NULL OR p.id_jornada = :idJornada)
       AND (:q::text IS NULL OR c.nombre ILIKE :qLike OR c.apellido ILIKE :qLike OR c.telefono ILIKE :qLike)
  ),
  grupos AS (
    SELECT COALESCE(id_grupo_pago::text, id_pago::text) AS grupo_key,
           MIN(id_grupo_pago::text) AS id_grupo_pago,
           MIN(fecha_pago) AS fecha_pago,
           SUM(monto) AS monto_total,
           bool_and(anulado) AS anulado,
           MAX(reg_id_registro) AS id_registro,
           MAX(cliente_nombre) AS cliente_nombre,
           MAX(cliente_apellido) AS cliente_apellido,
           MAX(cliente_telefono) AS cliente_telefono,
           MAX(membresia_nombre) AS membresia_nombre,
           json_agg(json_build_object(
             'id_pago', id_pago, 'canal_cobro', canal_cobro, 'monto', monto,
             'anulado', anulado, 'observaciones', observaciones
           ) ORDER BY id_pago) AS lineas
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarPagosAgrupados({ page, limit, q, idJornada } = {}) {
  // pagina/tamano: mismo clamp que listarPaginado.js (Math.max(1,...)/Math.min(100,...)).
  // replacements: idJornada (Number(idJornada) o null), q (o null), qLike (`%${q}%` o null), limit, offset.
  // filas = sequelize.query(`${BASE_CTE} SELECT * FROM grupos ORDER BY fecha_pago DESC, grupo_key LIMIT :limit OFFSET :offset`, { replacements, type: QueryTypes.SELECT })
  // [{ total }] = sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM grupos`, { replacements, type: QueryTypes.SELECT })
  // mapear cada fila a { grupo_key, id_grupo_pago, fecha_pago, monto_total, anulado, registro: { id_registro, cliente: { nombre, apellido, telefono }, membresia: { nombre } }, lineas }
}
```

The `ORDER BY fecha_pago DESC, grupo_key` tiebreaker makes the order deterministic when two groups share the exact same `fecha_pago` (mirrors how `tests/movimientosUnificados.test.ts` needed a deterministic order for same-timestamp rows).

- [x] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/listarPagosAgrupados.test.ts`
Expected: PASS (3 tests).

- [x] **Step 6: Wire `GET /api/pagos` to the new helper**

In `src/app/api/pagos/route.js`, replace the `listarPaginado(Pago, {...})` call in `GET` with `listarPagosAgrupados({ page: searchParams.get('page'), limit: searchParams.get('limit'), q, idJornada })`. Drop now-unused `Op`, `listarPaginado`, and the `include`/`RegistroMembresia`/`Cliente`/`Membresia` imports from the `GET` handler's concerns (keep whatever `POST` still needs — `Pago`, `RegistroMembresia`, `JornadaCaja`, `CANALES_COBRO`). Keep the existing `exigirPermiso(payload, 'pagos', 'ver')` check exactly where it is.

- [x] **Step 7: Write a route-level regression test for permisos, appended to the same test file**

```ts
// append to tests/listarPagosAgrupados.test.ts
import { GET as pagosGET } from '@/app/api/pagos/route';

describe('GET /api/pagos (route)', () => {
  it('403s for a role without pagos.ver (ENTRENADOR)', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ADMIN);
    const res = await pagosGET(new Request('http://localhost/api/pagos', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(403);
  });
});
```

- [x] **Step 8: Run the full test file to verify it passes**

Run: `npx vitest run tests/listarPagosAgrupados.test.ts`
Expected: PASS (4 tests).

- [x] **Step 9: Commit**

```bash
git add src/lib/db/listarPagosAgrupados.js src/app/api/pagos/route.js tests/listarPagosAgrupados.test.ts tests/helpers/registro.ts
git commit -m "feat: group pagos by id_grupo_pago in the listing, paginated in SQL"
```

---

## Task 2: Mixed-payment creation (`POST /api/pagos`)

**Files:**
- Modify: `src/app/api/pagos/route.js:53-95` (POST handler)
- Test: `tests/pagos.test.ts` (new file)

**Interfaces:**
- Consumes: `CANALES_COBRO` (`@/lib/canalesCobro`), `sequelize` (`@/lib/db/sequelize`), existing `Pago`/`RegistroMembresia`/`JornadaCaja` models.
- Produces: `POST /api/pagos` — legacy body `{ id_registro, monto, canal_cobro, observaciones? }` still returns `201` with a single `Pago` row, unchanged. New body `{ id_registro, lineas: [{ canal_cobro, monto }, ...], observaciones? }` (≥2 líneas) returns `201` with `{ id_grupo_pago: string, pagos: Pago[] }`.

- [x] **Step 1: Write the failing tests**

```ts
// tests/pagos.test.ts
import { describe, it, expect } from 'vitest';
import { Pago } from '@/lib/db/models';
import { POST as pagosPOST } from '@/app/api/pagos/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba } from './helpers/registro';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ efectivo_contado: 999999 }) }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('POST /api/pagos — pago mixto', () => {
  it('creates N rows sharing one id_grupo_pago for a mixed payload', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, {
        id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 100 }, { canal_cobro: 'TARJETA', monto: 50 }],
      }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.pagos).toHaveLength(2);
      expect(body.id_grupo_pago).toBeTruthy();
      expect(body.pagos.every((p: { id_grupo_pago: string }) => p.id_grupo_pago === body.id_grupo_pago)).toBe(true);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rejects a mixed payload with fewer than 2 líneas and creates zero rows', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const antes = await Pago.count({ where: { id_registro } });
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 100 }] }));
      expect(res.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(antes);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rejects a mixed payload with an invalid línea and creates zero rows (atomic)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, {
        id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 100 }, { canal_cobro: 'EFECTIVO', monto: -5 }],
      }));
      expect(res.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(0);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('keeps the legacy single-canal payload working unchanged', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 75, canal_cobro: 'QR' }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id_grupo_pago).toBeFalsy();
      expect(Number(body.monto)).toBe(75);
    } finally { await cerrarJornada(id_jornada, token); }
  });
});
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/pagos.test.ts`
Expected: FAIL (current handler ignores `lineas` and tries to create a single `Pago` with `monto: undefined`, tripping the existing presence check with a 400 for the wrong reason, or creating a bad row).

- [x] **Step 3: Implement the mixed branch in `POST` of `src/app/api/pagos/route.js`**

Add `import { randomUUID } from 'crypto';` and `import sequelize from '@/lib/db/sequelize';`. Destructure `const { id_registro, monto, canal_cobro, observaciones, lineas } = body;`. Branch immediately: if `lineas !== undefined`, validate `Array.isArray(lineas) && lineas.length >= 2` (400 "Un pago mixto necesita al menos 2 líneas" otherwise), then validate each línea's `canal_cobro`/`monto` with the exact same rules as the legacy single check (400 on the first failure found, before any row is created). Otherwise keep the current legacy single-value validation byte-for-byte. Look up `registro`/`jornadaAbierta` once, after validation, before branching on how to create (same checks, same error messages/status codes as today). For the mixed branch, generate `const idGrupoPago = randomUUID()` and, inside `await sequelize.transaction(async (t) => { ... })`, call `Pago.bulkCreate(lineas.map((l) => ({ id_registro, id_jornada: jornadaAbierta.id_jornada, id_grupo_pago: idGrupoPago, monto: l.monto, canal_cobro: l.canal_cobro, id_personal: payload.id_personal, observaciones: observaciones || null, anulado: false })), { transaction: t, returning: true })`; return `NextResponse.json({ id_grupo_pago: idGrupoPago, pagos }, { status: 201 })`. Keep the legacy branch's `Pago.create(...)` and its `201` response exactly as today.

- [x] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/pagos.test.ts`
Expected: PASS (4 tests).

- [x] **Step 5: Commit**

```bash
git add src/app/api/pagos/route.js tests/pagos.test.ts
git commit -m "feat: accept a lineas array for mixed payments in POST /api/pagos"
```

---

## Task 3: Group anulación with row locking (`PATCH /api/pagos/[id]/anular`)

**Files:**
- Modify: `src/app/api/pagos/[id]/anular/route.js`
- Test: `tests/pagos.test.ts` (append)

**Interfaces:**
- Consumes: the mixed-creation response from Task 2 (`POST /api/pagos` with `lineas`) to seed a group to anular.
- Produces: `PATCH /api/pagos/:id/anular` — for a single-line pago, same observable behavior as today (`200` with one updated `Pago`, `404` if missing/already anulado); for a line belonging to a group, `200` with `{ id_grupo_pago, pagos: Pago[] }` (every line of that group, now anulado), `404` if the group was already anulado (including by a concurrent request that won the race).

- [x] **Step 1: Write the failing tests**

```ts
// append to tests/pagos.test.ts
import { PATCH as anularPATCH } from '@/app/api/pagos/[id]/anular/route';

function reqPatch(url: string, token: string, body: unknown) {
  return new Request(url, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

describe('PATCH /api/pagos/[id]/anular — pago mixto', () => {
  it('anulando una línea del grupo anula todas las líneas', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, {
        id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 100 }, { canal_cobro: 'TARJETA', monto: 50 }],
      }))).json();

      const res = await anularPATCH(
        reqPatch(`http://localhost/api/pagos/${creado.pagos[0].id_pago}/anular`, token, { motivo: 'test' }),
        { params: Promise.resolve({ id: String(creado.pagos[0].id_pago) }) }
      );
      expect(res.status).toBe(200);

      const lineas = await Pago.findAll({ where: { id_grupo_pago: creado.id_grupo_pago } });
      expect(lineas).toHaveLength(2);
      expect(lineas.every((p) => p.get('anulado') === true)).toBe(true);
      expect(new Set(lineas.map((p) => p.get('anulado_por')))).toEqual(new Set([ID_ADMIN]));
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('no afecta un grupo distinto', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const grupoA = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 10 }, { canal_cobro: 'QR', monto: 10 }] }))).json();
      const grupoB = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 20 }, { canal_cobro: 'QR', monto: 20 }] }))).json();

      await anularPATCH(reqPatch(`http://localhost/api/pagos/${grupoA.pagos[0].id_pago}/anular`, token, { motivo: 'test' }), { params: Promise.resolve({ id: String(grupoA.pagos[0].id_pago) }) });

      const lineasB = await Pago.findAll({ where: { id_grupo_pago: grupoB.id_grupo_pago } });
      expect(lineasB.every((p) => p.get('anulado') === false)).toBe(true);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('dos anulaciones concurrentes sobre el mismo grupo: una 200, la otra 404 (sin doble auditoría)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, {
        id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 10 }, { canal_cobro: 'QR', monto: 10 }],
      }))).json();

      const [r1, r2] = await Promise.all([
        anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[0].id_pago}/anular`, token, { motivo: 'concurrente-1' }), { params: Promise.resolve({ id: String(creado.pagos[0].id_pago) }) }),
        anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[1].id_pago}/anular`, token, { motivo: 'concurrente-2' }), { params: Promise.resolve({ id: String(creado.pagos[1].id_pago) }) }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 404]);

      const lineas = await Pago.findAll({ where: { id_grupo_pago: creado.id_grupo_pago } });
      expect(lineas.every((p) => p.get('anulado') === true)).toBe(true);
      // ambas líneas quedan con el motivo de la request que ganó la carrera, no una mezcla
      expect(new Set(lineas.map((p) => p.get('motivo_anulacion'))).size).toBe(1);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('un pago simple se anula solo (regresión, sin grupo)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 40, canal_cobro: 'QR' }))).json();
      const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, token, { motivo: 'test' }), { params: Promise.resolve({ id: String(creado.id_pago) }) });
      expect(res.status).toBe(200);
      const segundaVez = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, token, { motivo: 'otra vez' }), { params: Promise.resolve({ id: String(creado.id_pago) }) });
      expect(segundaVez.status).toBe(404);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('403 para ENTRENADOR (sin permiso pagos.anular)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 40, canal_cobro: 'QR' }))).json();
      const tokenEntrenador = await tokenPara(['ENTRENADOR'], ID_ADMIN);
      const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, tokenEntrenador, { motivo: 'test' }), { params: Promise.resolve({ id: String(creado.id_pago) }) });
      expect(res.status).toBe(403);
    } finally { await cerrarJornada(id_jornada, token); }
  });
});
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/pagos.test.ts`
Expected: FAIL — only the first línea gets anulado on the cascade test; the concurrency test may also fail (both could currently 200, or the second could 500 on the `anulado` check racing the read-then-write in the current unlocked code).

- [x] **Step 3: Implement the locked cascade in `PATCH` of `src/app/api/pagos/[id]/anular/route.js`**

Add `import sequelize from '@/lib/db/sequelize';`. Replace the body with: load `const pagoExistente = await Pago.findByPk(id);` and 404 if missing (drop the old `pago.anulado` short-circuit here — that check now happens after the lock, inside the transaction, so a race can't slip through it). Build `datosAnulacion` from `motivo`/`payload.id_personal`/`new Date()` once, same fields as today. Define a local `class ErrorNegocio extends Error {}` (same pattern as `src/app/api/ventas/route.js`). Then:

```js
const where = pagoExistente.id_grupo_pago
  ? { id_grupo_pago: pagoExistente.id_grupo_pago }
  : { id_pago: pagoExistente.id_pago };

try {
  const pagos = await sequelize.transaction(async (t) => {
    const lineas = await Pago.findAll({ where, transaction: t, lock: t.LOCK.UPDATE });
    if (lineas.length === 0 || lineas.some((l) => l.anulado)) {
      throw new ErrorNegocio('No encontrado');
    }
    await Pago.update(datosAnulacion, { where, transaction: t });
    return Pago.findAll({ where, transaction: t });
  });

  if (!pagoExistente.id_grupo_pago) {
    return NextResponse.json(pagos[0]);
  }
  return NextResponse.json({ id_grupo_pago: pagoExistente.id_grupo_pago, pagos });
} catch (err) {
  if (err instanceof ErrorNegocio) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }
  throw err;
}
```

The `FOR UPDATE` lock (`lock: t.LOCK.UPDATE`) is what makes the concurrency test pass: the second transaction blocks on the lock until the first commits, then re-reads `anulado` and finds it already `true`, so it throws and 404s instead of re-applying `datosAnulacion`.

- [x] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/pagos.test.ts`
Expected: PASS (all tests in the file, Tasks 2 + 3 combined). If the concurrency test is flaky (both requests occasionally returning 200), re-run it 3 times in a row to confirm the lock is actually serializing — a flake here means the `where` clause or the lock isn't scoped correctly and needs systematic-debugging, not a retry-until-green.

- [x] **Step 5: Run the whole suite to check for regressions**

Run: `npm test`
Expected: PASS (no existing test touches `pagos`, so this should be purely additive).

- [x] **Step 6: Commit**

```bash
git add src/app/api/pagos/[id]/anular/route.js tests/pagos.test.ts
git commit -m "feat: cascade anulación to every línea of a pago mixto's group, with row locking"
```

---

## Task 4: Frontend — mixed-payment form and grouped table

**Files:**
- Modify: `src/app/dashboard/pagos/PageClient.tsx`

**Interfaces:**
- Consumes: `GET /api/pagos` response shape from Task 1 (`PagoAgrupado[]`), `POST /api/pagos` mixed body from Task 2, `PATCH /api/pagos/:id/anular` cascade from Task 3.

- [x] **Step 1: Replace the `Pago` type with the grouped shape**

```ts
type LineaPago = { id_pago: number; canal_cobro: string; monto: string; anulado: boolean; observaciones: string | null };
type PagoAgrupado = {
  grupo_key: string;
  id_grupo_pago: string | null;
  fecha_pago: string;
  monto_total: string;
  anulado: boolean;
  registro: { id_registro: number; cliente: { nombre: string; apellido: string; telefono: string }; membresia: { nombre: string } };
  lineas: LineaPago[];
};
```
Update `useCrudResource<Pago>('pagos')` to `useCrudResource<PagoAgrupado>('pagos')`, and `idKey={(p) => p.id_pago}` in `DataTable` to `idKey={(p) => p.grupo_key}`.

- [x] **Step 2: Add mixed-mode state and reset it with the modal**

```ts
const [esMixto, setEsMixto] = useState(false);
const [lineasMixtas, setLineasMixtas] = useState<{ canal_cobro: string; monto: string }[]>([{ canal_cobro: '', monto: '' }, { canal_cobro: '', monto: '' }]);
```
Reset both (`setEsMixto(false)`, `setLineasMixtas([...the two empty lines...])`) wherever the modal is opened (`setModalAbierto(true)` in the `+ Registrar pago` button) and on successful submit.

- [x] **Step 3: Branch `handleSubmit` on `esMixto`**

When `esMixto` is true, build `lineas: lineasMixtas.map((l) => ({ canal_cobro: l.canal_cobro, monto: l.monto }))` and call `crear({ id_registro, lineas, observaciones })` instead of the legacy `{ monto, canal_cobro, observaciones }` payload; keep the legacy branch exactly as it is today. Validate client-side (each línea has a non-empty `canal_cobro` and a `monto > 0`) before calling `crear`, showing the existing `mostrar(mensajeError(err), 'error')` toast path on failure — this is advisory only, the backend from Task 2 is what actually enforces it.

- [x] **Step 4: Add the checkbox + dynamic lines UI to the "Registrar pago" modal**

Add a checkbox "Pago mixto" right after the inscripción `FormField`. When unchecked, render the existing monto/canal `FormField`s unchanged. When checked, render `lineasMixtas.map(...)` — one row per línea with a `canal_cobro` select (`CANALES_COBRO` options, same as today) and a `monto` number input, each updating `lineasMixtas` via `setLineasMixtas` (map + replace at index), plus a "Quitar" button (styled like the table's `RowActionButton` danger variant) disabled when `lineasMixtas.length <= 2`, a "+ Agregar línea" `Button` (`variante="secondary"`) that appends `{ canal_cobro: '', monto: '' }`, and a running total line (`Bs {lineasMixtas.reduce((acc, l) => acc + (Number(l.monto) || 0), 0).toFixed(2)}`).

- [x] **Step 5: Render grouped rows in the table with an expandable breakdown**

Add local state `const [expandidos, setExpandidos] = useState<Set<string>>(new Set());` with a toggle helper that adds/removes `p.grupo_key`. In the `canal` column's `render`, if `p.lineas.length === 1` show `p.lineas[0].canal_cobro` unchanged; otherwise render a button showing `Mixto ▾`/`Mixto ▸` (toggling `expandidos`) and, when expanded, a small stacked list below it of `${l.canal_cobro}: ${Number(l.monto).toFixed(2)}` per línea (inside the same table cell — no change to `DataTable`). Change the `monto` column to read `Number(p.monto_total).toFixed(2)` and the `estado`/anular-button logic to read `p.anulado`.

- [x] **Step 6: Update the anular flow and its confirm dialog for groups**

`anulando` becomes a `PagoAgrupado`. `anular(motivo)` calls `cerrar(anulando.lineas[0].id_pago, { motivo })` (backend cascades from any línea id, per Task 3). In the `ConfirmDialog`, when `anulando.lineas.length > 1`, adjust `descripcion` to mention it will anular all `anulando.lineas.length` líneas of the mixed payment (total `Bs {Number(anulando.monto_total).toFixed(2)}`); otherwise keep today's wording (one pago, its monto).

- [x] **Step 7: Manual verification in the browser (no component-test infra exists in this repo)**

Run: `npm run dev`, open `/dashboard/pagos` as ADMIN or RECEPCION. Verify:
- A normal (unchecked) payment still saves and lists exactly as before.
- Checking "Pago mixto" shows 2 lines by default; "+ Agregar línea" adds a third; "Quitar" is disabled at 2 lines; the running total updates as you type.
- Submitting a mixed payment shows one row in the table with the "Mixto" badge and the correct total; clicking it expands the per-channel breakdown.
- Anulando a mixed row's único botón anula toda la fila (recarga y ya no aparece como vigente); anulando un pago simple sigue funcionando igual que antes.

- [x] **Step 8: Commit**

```bash
git add src/app/dashboard/pagos/PageClient.tsx
git commit -m "feat: add mixed-payment form and grouped table to the Pagos screen"
```
