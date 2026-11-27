# apkarenagym (app cliente/entrenador) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Gimnasioarena a client-facing API (`/api/cliente/*`) and a new Flutter app (`apkarenagym`, two modes: Cliente / Entrenador) that together replace `arenagymapk`'s old-backend integration, matching its screens/style, minus the deferred photo-progress module.

**Architecture:** Backend mirrors the existing `personal` auth pattern for a new `clientes` auth block (separate JWT secret/claim), reuses existing staff endpoints for entrenador features wherever they already work, and extends `POST /api/rutinas` for archive+notify+IA origin. Flutter is a clean `flutter create`, ported screen-by-screen from `arenagymapk` with field names translated to Gimnasioarena's real columns.

**Tech Stack:** Next.js 16 (Edge middleware via `jose`), Sequelize/Postgres (Supabase), Vitest (backend tests, handlers called directly per existing `tests/roles.test.ts` convention). Flutter/Dart, `flutter_secure_storage`, `http` package, `--dart-define` for config.

**Spec:** `docs/superpowers/specs/2026-11-26-apkarenagym-design.md` (this plan assumes it's been read; field names, JSON contracts, and scope decisions live there, not repeated here except where a task needs the exact value).

## Global Constraints

- Every `/api/cliente/*` field name matches the real column name in `arena_gym_schema.sql` (spec §3).
- `id_cliente` for any `/api/cliente/*` operation comes only from the verified JWT payload, never from the URL or body (spec §5.2).
- `CLIENTE_JWT_SECRET` is a distinct env var from `PERSONAL_JWT_SECRET`; client payload includes `rol: 'CLIENTE'` (spec §5.1).
- No endpoint under `/api/cliente/*` or staff endpoint touched in this plan ever returns `password_hash`, `codigo_activacion`, `intentos_fallidos`, or payment data (spec §4.2).
- `registros_cumplimiento.completado` stays boolean; no `registrado_por` column is added (spec §7.6).
- `metas` creation/update is staff-only (`ENTRENADOR`/`ADMIN`); the client app only reads (spec §7.8).
- All new backend tests follow the existing convention in `tests/roles.test.ts`: import route handlers directly, build a `Request`/`NextRequest`, use a `tokenPara`-style helper, run with `npm test` (vitest).
- Flutter acceptance per slice (not full TDD — matches the project owner's own criteria): `flutter analyze` clean + manual run in emulator + curl-verified backend first.
- `America/La_Paz` for every business-date calculation (racha, `diasDelMes`, `fecha` of cumplimiento) — RN-15.

## Review Focus

1. **Activating an account with someone else's phone number but a wrong/expired code** — must get the generic "código inválido o vencido" message, not a different message that reveals whether the phone exists (spec §5.4). Covered by Task 4.
2. **A client JWT presented to any staff (`/api/*` non-cliente) endpoint** — must be rejected (401/403), not accepted because `verificarAuthPersonal` happens to parse it. Covered by Task 2 (separate secret makes this fail verification, not just role check) and Task 4's negative test.
3. **An `ENTRENADOR` token calling a cliente-owned resource by someone else's id** (e.g. `GET /api/cliente/...` isn't reachable with a personal token at all, but the inverse — a cliente token hitting `/api/clientes/:id` for a different client, or `/api/cliente/registros-cumplimiento?id_rutina_ejercicio=` for an exercise that belongs to another client's rutina) — must 404, not leak the row. Covered by Task 9 and Task 10.
4. **Assigning a rutina to a client who already has an `ACTIVA` one** — must archive the old one and succeed, not bounce with the raw unique-constraint error the current `POST /api/rutinas` returns today. Covered by Task 13 (this is the confirmed gap from the spec's §7.10).
5. **Requesting an IA rutina proposal for a client without vigente consentimiento, or whose evaluación is stale** — the trigger already blocks `propuestas_rutina` inserts without consent (RN-09); the endpoint must surface that 422 message as-is, not swallow it as a 500. Covered by Task 14.

---

## Phase 0 — Backend prerequisites

### Task 1: `clientes` security columns + migration

**Files:**
- Create: `scripts/migrations/2026-11-26-clientes-seguridad-cliente.sql`
- Modify: `src/lib/db/models/cliente.js`
- Modify: `arena_gym_schema.sql` (append the same columns to keep the schema file authoritative, per existing convention of the file being the source of truth)
- Test: `tests/migrations/clientes-columnas.test.ts`

**Interfaces:**
- Produces: `clientes.codigo_activacion VARCHAR(10)`, `clientes.codigo_activacion_expira TIMESTAMPTZ`, `clientes.intentos_fallidos SMALLINT NOT NULL DEFAULT 0`, `clientes.bloqueado_hasta TIMESTAMPTZ` — these four columns, available to every later task via the `Cliente` Sequelize model.

- [x] **Step 1: Write the migration SQL**
```sql
ALTER TABLE clientes
  ADD COLUMN codigo_activacion VARCHAR(10),
  ADD COLUMN codigo_activacion_expira TIMESTAMPTZ,
  ADD COLUMN intentos_fallidos SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN bloqueado_hasta TIMESTAMPTZ;
```
Append the same four lines to the `CREATE TABLE clientes (...)` block in `arena_gym_schema.sql` (after `registrado_por`, before the closing `CONSTRAINT`s) so the schema file matches the live DB.

- [x] **Step 2: Run the migration against the dev DB**

Run: `node --env-file=.env.local -e "require('pg'); const {Client}=require('pg'); (async()=>{const c=new Client({connectionString:process.env.DB_URL}); await c.connect(); await c.query(require('fs').readFileSync('scripts/migrations/2026-11-26-clientes-seguridad-cliente.sql','utf8')); await c.end();})()"` (adjust to however `scripts/seed.mjs` connects — reuse that connection pattern instead of inventing a new one).
Expected: no error; `\d clientes` in `psql` shows the 4 new columns.

- [x] **Step 3: Add the 4 fields to the `Cliente` model**

In `src/lib/db/models/cliente.js`, add to the `Cliente.init` field map: `codigo_activacion: DataTypes.STRING(10)`, `codigo_activacion_expira: DataTypes.DATE`, `intentos_fallidos: DataTypes.SMALLINT`, `bloqueado_hasta: DataTypes.DATE`. Add all four to the existing `defaultScope.attributes.exclude` array alongside `password_hash`/`fcm_token` — they must never appear in any JSON response.

- [x] **Step 4: Write the test**
```ts
import { describe, it, expect } from 'vitest';
import { Cliente } from '@/lib/db/models';

describe('Cliente model: security columns', () => {
  it('excludes codigo_activacion/intentos_fallidos/bloqueado_hasta from default scope', async () => {
    const cliente = await Cliente.create({
      nombre: 'Test', apellido: 'Migración', telefono: '70000001',
      fecha_nacimiento: '1990-01-01', registrado_por: 1,
      codigo_activacion: '123456', codigo_activacion_expira: new Date(),
    });
    const leido = await Cliente.findByPk(cliente.id_cliente);
    expect(leido!.get('codigo_activacion')).toBeUndefined();
    await cliente.destroy();
  });
});
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- clientes-columnas`
Expected: PASS

- [x] **Step 6: Commit**
```bash
git add scripts/migrations/2026-11-26-clientes-seguridad-cliente.sql src/lib/db/models/cliente.js arena_gym_schema.sql tests/migrations/clientes-columnas.test.ts
git commit -m "feat: add activation-code and login-throttle columns to clientes"
```

### Task 2: `clienteAuth.js` — mirrors `personalAuth.js`

**Files:**
- Create: `src/lib/auth/clienteAuth.js`
- Test: `tests/helpers/clienteAuth.test.ts`

**Interfaces:**
- Consumes: none (new module), but copies the exact pattern of `src/lib/auth/personalAuth.js:1-33` (`jose` `SignJWT`/`jwtVerify`, Edge-safe).
- Produces: `firmarTokenCliente(cliente: {id_cliente, nombre, apellido, telefono}): Promise<string>`, `verificarAuthCliente(request: Request): Promise<{id_cliente, nombre, apellido, telefono, rol: 'CLIENTE'} | null>` — every later cliente-route task calls these two.

- [x] **Step 1: Write the failing test**
```ts
import { describe, it, expect } from 'vitest';
import { firmarTokenCliente, verificarAuthCliente } from '@/lib/auth/clienteAuth';
import { verificarAuthPersonal } from '@/lib/auth/personalAuth';

describe('clienteAuth', () => {
  it('produces a token verificarAuthCliente accepts, with rol CLIENTE', async () => {
    const token = await firmarTokenCliente({ id_cliente: 9, nombre: 'Ana', apellido: 'Pérez', telefono: '71234567' });
    const req = new Request('http://x', { headers: { authorization: `Bearer ${token}` } });
    const payload = await verificarAuthCliente(req);
    expect(payload?.id_cliente).toBe(9);
    expect(payload?.rol).toBe('CLIENTE');
  });

  it('a cliente token is rejected by verificarAuthPersonal (different secret)', async () => {
    const token = await firmarTokenCliente({ id_cliente: 9, nombre: 'Ana', apellido: 'Pérez', telefono: '71234567' });
    const req = new Request('http://x', { headers: { authorization: `Bearer ${token}` } });
    const payload = await verificarAuthPersonal(req);
    expect(payload).toBeNull();
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- clienteAuth`
Expected: FAIL (module not found)

- [x] **Step 3: Implement `clienteAuth.js`**

Copy `personalAuth.js`'s structure exactly: `secret()` reads `process.env.CLIENTE_JWT_SECRET`; `firmarTokenCliente` signs `{ id_cliente, nombre, apellido, telefono, rol: 'CLIENTE' }` with `12h` expiry (same as personal — spec doesn't call for a different session length); `verificarAuthCliente` returns `payload` on success, `null` on any failure, same try/catch shape as `verificarAuthPersonal`. No `exigirRol` equivalent needed (single implicit role).

- [x] **Step 4: Add `CLIENTE_JWT_SECRET` to `.env.local` (dev) and note it in the PR for production env vars**

Document in the task's commit message that `CLIENTE_JWT_SECRET` and `QR_ASISTENCIA_SECRET` (needed by Task 7) must be set in Vercel before this ships.

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- clienteAuth`
Expected: PASS

- [x] **Step 6: Commit**
```bash
git add src/lib/auth/clienteAuth.js tests/helpers/clienteAuth.test.ts
git commit -m "feat: add clienteAuth, mirroring personalAuth with its own JWT secret"
```

### Task 3: `proxy.ts` branch for `/api/cliente/*`

**Files:**
- Modify: `src/proxy.ts:5,21-28`
- Test: `tests/proxy.cliente.test.ts`

**Interfaces:**
- Consumes: `verificarAuthCliente` from Task 2.
- Produces: requests to `/api/cliente/*` (except login/activar-cuenta) are 401'd by the proxy itself when no valid cliente token is present, before reaching the route handler — every later `/api/cliente/*` route task relies on this already having run.

- [x] **Step 1: Write the failing test**
```ts
import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

describe('proxy: /api/cliente/*', () => {
  it('allows POST /api/cliente/login without a token', async () => {
    const req = new NextRequest('http://localhost/api/cliente/login', { method: 'POST' });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('blocks /api/cliente/perfil with no token', async () => {
    const req = new NextRequest('http://localhost/api/cliente/perfil', { method: 'GET' });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });

  it('allows /api/cliente/perfil with a valid cliente token', async () => {
    const token = await firmarTokenCliente({ id_cliente: 1, nombre: 'A', apellido: 'B', telefono: '1' });
    const req = new NextRequest('http://localhost/api/cliente/perfil', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('blocks /api/cliente/perfil with a personal token (wrong secret)', async () => {
    const { firmarTokenPersonal } = await import('@/lib/auth/personalAuth');
    const token = await firmarTokenPersonal({ id_personal: 1, usuario: 'x', nombre: 'A', apellido: 'B', roles: ['ADMIN'] });
    const req = new NextRequest('http://localhost/api/cliente/perfil', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- proxy.cliente`
Expected: FAIL (`/api/cliente/login` currently 401s, `/api/cliente/perfil` with a cliente token currently 401s because `verificarAuthPersonal` doesn't recognize it)

- [x] **Step 3: Implement the branch in `proxy.ts`**

Add `/api/cliente/login` and `/api/cliente/activar-cuenta` to `RUTAS_PUBLICAS` (line 5). Replace the single `verificarAuthPersonal` call (lines 25-28) with a branch: if `pathname.startsWith('/api/cliente/')`, call `verificarAuthCliente`; else call `verificarAuthPersonal` as today. Same 401 response shape either way.

- [x] **Step 4: Run test to verify it passes**

Run: `npm test -- proxy.cliente`
Expected: PASS

- [x] **Step 5: Run the full existing suite to confirm no regression on staff routes**

Run: `npm test`
Expected: all previously-passing tests still pass.

- [x] **Step 6: Commit**
```bash
git add src/proxy.ts tests/proxy.cliente.test.ts
git commit -m "feat: route /api/cliente/* through verificarAuthCliente in proxy.ts"
```

### Task 4: `POST /api/cliente/activar-cuenta` + `POST /api/cliente/login` (rate limit)

**Files:**
- Create: `src/app/api/cliente/activar-cuenta/route.js`
- Create: `src/app/api/cliente/login/route.js`
- Modify: `src/app/api/clientes/route.js` (POST — generate `codigo_activacion`/`codigo_activacion_expira` on client creation, per spec §5.4)
- Test: `tests/cliente.activar-login.test.ts`

**Interfaces:**
- Consumes: `firmarTokenCliente`, `verificarAuthCliente` (Task 2); `Cliente` model with Task 1's 4 columns.
- Produces: a valid cliente JWT (string) returned from `/api/cliente/login`, consumed by every later `/api/cliente/*` task's tests as the `Authorization` header.

- [x] **Step 1: Write the failing tests**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import bcrypt from 'bcryptjs';
import { POST as activarPOST } from '@/app/api/cliente/activar-cuenta/route';
import { POST as loginPOST } from '@/app/api/cliente/login/route';
import { Cliente } from '@/lib/db/models';

function reqJson(url: string, body: unknown) {
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

describe('POST /api/cliente/activar-cuenta', () => {
  let cliente: Cliente;
  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Test', apellido: 'Activa', telefono: '70000010', fecha_nacimiento: '1990-01-01',
      registrado_por: 1, codigo_activacion: '123456', codigo_activacion_expira: new Date(Date.now() + 10 * 60_000),
    });
  });

  it('activates with the right code and sets password_hash', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000010', codigo: '123456', password: 'Clave123' }));
    expect(res.status).toBe(200);
  });

  it('rejects a wrong code with the generic message', async () => {
    const otro = await Cliente.create({ nombre: 'T', apellido: 'B', telefono: '70000011', fecha_nacimiento: '1990-01-01', registrado_por: 1, codigo_activacion: '999999', codigo_activacion_expira: new Date(Date.now() + 10 * 60_000) });
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000011', codigo: '000000', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe('Código inválido o vencido');
    await otro.destroy();
  });

  it('rejects a nonexistent phone with the SAME message (no enumeration)', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000099', codigo: '000000', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe('Código inválido o vencido');
  });
});

describe('POST /api/cliente/login', () => {
  let cliente: Cliente;
  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Test', apellido: 'Login', telefono: '70000020', fecha_nacimiento: '1990-01-01',
      registrado_por: 1, password_hash: await bcrypt.hash('Clave123', 10),
    });
  });

  it('logs in with the right password', async () => {
    const res = await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.token).toBeTruthy();
    expect(body.cliente.id_cliente).toBe(cliente.id_cliente);
  });

  it('blocks after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'mal' }));
    }
    const res = await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'Clave123' }));
    expect(res.status).toBe(423);
  });
});
```

- [x] **Step 2: Run tests to verify they fail**

Run: `npm test -- cliente.activar-login`
Expected: FAIL (routes don't exist)

- [x] **Step 3: Implement `POST /api/clientes` code generation**

In the existing client-creation handler (`src/app/api/clientes/route.js`, `POST`), after building the `Cliente.create(...)` payload, add `codigo_activacion` (6 random digits, `Math.floor(100000 + Math.random() * 900000).toString()`) and `codigo_activacion_expira` (`new Date(Date.now() + 15 * 60_000)`) only when `password_hash` isn't set (new, unactivated client). Return the code in the create response (staff-only, already behind `verificarAuthPersonal`) so the dashboard can show it per spec §14.

- [x] **Step 4: Implement `POST /api/cliente/activar-cuenta`**

`async function POST(request)`: read `{telefono, codigo, password}`; `Cliente.unscoped().findOne({ where: { telefono } })`; if not found, or `password_hash` already set, or `codigo_activacion !== codigo`, or `codigo_activacion_expira < now`, return the **same** `422 { error: 'Código inválido o vencido' }` in every case (no branching message). On success: `bcrypt.hash(password, 10)`, set `password_hash`, clear `codigo_activacion`/`codigo_activacion_expira`, save, return `200 { message: 'Cuenta activada correctamente.' }`.

- [x] **Step 5: Implement `POST /api/cliente/login`**

`async function POST(request)`: read `{telefono, password}`; `Cliente.unscoped().findOne({ where: { telefono, activo: true } })`. If `bloqueado_hasta` is in the future, return `423 { error: 'Cuenta bloqueada temporalmente. Intenta de nuevo en N minutos.' }` (compute `N` from `bloqueado_hasta - now`). Else `bcrypt.compare`; on failure, `intentos_fallidos += 1`, and if it reaches 5, set `bloqueado_hasta = now + 15min` and reset `intentos_fallidos = 0`; return `401 { error: 'Teléfono o contraseña incorrectos' }`. On success: reset `intentos_fallidos = 0`, set `ultimo_acceso = now`, `firmarTokenCliente(cliente)`, return `200 { token, cliente: { id_cliente, nombre, apellido, telefono, email, foto_perfil_url } }` (explicit field list, never spread the whole model).

- [x] **Step 6: Run tests to verify they pass**

Run: `npm test -- cliente.activar-login`
Expected: PASS

- [x] **Step 7: Commit**
```bash
git add src/app/api/cliente/activar-cuenta/route.js src/app/api/cliente/login/route.js src/app/api/clientes/route.js tests/cliente.activar-login.test.ts
git commit -m "feat: add client activation code generation and /api/cliente/login + /api/cliente/activar-cuenta"
```

## Phase 1 — Consentimiento

### Task 5: Consentimiento endpoints

**Files:**
- Create: `src/app/api/cliente/consentimiento/route.js` (GET, POST)
- Create: `src/app/api/cliente/consentimiento/revocar/route.js` (POST)
- Test: `tests/cliente.consentimiento.test.ts`

**Interfaces:**
- Consumes: `verificarAuthCliente` (Task 2), a logged-in cliente's token (Task 4's login test pattern).
- Produces: `{ vigente, version_aceptada, aceptado_at, revocado_at, version_actual, texto }` shape consumed by Task 6's `/perfil` and by the Flutter consent screen.

- [x] **Step 1: Write the failing tests** — cover: GET before accepting (`vigente: false`), POST with correct `version` sets `vigente: true`, POST with wrong `version` → 422, POST `/revocar` sets `vigente: false` but keeps `aceptado_at` from before (RNF per spec §7.2).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Define `VERSION_ACTUAL_CONSENTIMIENTO = '1.0'` and `TEXTO_CONSENTIMIENTO` as constants** in a new `src/lib/consentimiento.js` (shared between this route and Task 6's `/perfil`).

- [x] **Step 4: Implement the three handlers** using `verificarAuthCliente`, `payload.id_cliente`, reading/writing `consentimiento_at`/`consentimiento_version`/`consentimiento_revocado_at` on the `Cliente` row exactly as the staff-side `PATCH /api/clientes/[id]/consentimiento` already does (reuse that update logic by extracting it into a shared helper if it's a small function, otherwise duplicate the 3-line update — don't import a staff-only route module into a cliente one).

- [x] **Step 5: Run to verify pass.**

- [x] **Step 6: Commit**
```bash
git add src/app/api/cliente/consentimiento src/lib/consentimiento.js tests/cliente.consentimiento.test.ts
git commit -m "feat: add client consent accept/revoke endpoints"
```

## Phase 2 — Perfil, Asistencias, Notificaciones, Rutina, Evaluaciones/Metas (cliente, read side)

### Task 6: `GET/PATCH /api/cliente/perfil`

**Files:**
- Create: `src/app/api/cliente/perfil/route.js`
- Test: `tests/cliente.perfil.test.ts`

**Interfaces:**
- Consumes: `v_membresias_vigentes` (raw SQL via `sequelize.query` or a read-only model — check if one already exists for staff use before creating a new one), Task 5's consent constants/shape.
- Produces: the `{cliente, membresia_activa, consentimiento}` shape from spec §7.3, consumed by the Flutter "Inicio" screen (Task 18).

- [x] **Step 1: Write failing tests** — GET returns own cliente + null membresía when none vigente + membresía when one exists; PATCH only updates `telefono`/`email`/`foto_perfil_url` and silently ignores any other field sent (e.g. a `activo: false` in the body must NOT change `activo`).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Implement GET** — `verificarAuthCliente`, fetch `Cliente.findByPk(payload.id_cliente)`, query `v_membresias_vigentes` by `id_cliente` (check if a Sequelize model `vMembresiasVigentes.js` already exists per `ESTRUCTURA.md`'s mention of view models — reuse it if so, else `sequelize.query('SELECT * FROM v_membresias_vigentes WHERE id_cliente = :id', { replacements: { id: payload.id_cliente }, type: QueryTypes.SELECT })`), build the response.

- [x] **Step 4: Implement PATCH** — destructure only `{telefono, email, foto_perfil_url}` from the body before calling `.update()`, so no other field can be set regardless of what's sent.

- [x] **Step 5: Run to verify pass.**

- [x] **Step 6: Commit**
```bash
git add src/app/api/cliente/perfil/route.js tests/cliente.perfil.test.ts
git commit -m "feat: add GET/PATCH /api/cliente/perfil"
```

### Task 7: Asistencias (resumen + QR generate) + staff QR-scan endpoint

**Files:**
- Create: `src/app/api/cliente/asistencias/route.js` (GET)
- Create: `src/app/api/cliente/asistencia-qr/route.js` (GET)
- Create: `src/app/api/asistencias/qr/route.js` (POST, staff)
- Modify: `src/app/api/asistencias/route.js` (extract the creation logic — membership check, límite check, `metodo`-aware insert — into an exported function both the existing manual POST and the new QR POST call, so neither duplicates nor bypasses the other's validation; this directly addresses Review Focus #4's sibling risk on the attendance side, per spec §5.6/§7.4)
- Test: `tests/cliente.asistencias.test.ts`, `tests/asistencias.qr.test.ts`

**Interfaces:**
- Consumes: `verificarAuthCliente`; a shared `crearAsistencia({id_cliente, metodo, id_personal}): Promise<Asistencia>` exported from `src/app/api/asistencias/route.js` (or moved to `src/lib/db/crearAsistencia.js` if the existing file's POST can't cleanly export it — prefer extracting to a lib file to avoid importing a route module).
- Produces: `crearAsistencia` is the function Task-level tests for both the manual and QR paths call; a QR JWT (`QR_ASISTENCIA_SECRET`, 120s) that only this phase's two routes sign/verify.

- [x] **Step 1: Write failing tests** for: `GET /api/cliente/asistencias?mes=` shape (totalMes/totalHistorico/racha/ultimaVisita/diasDelMes, computed in `America/La_Paz`); `GET /api/cliente/asistencia-qr` returns a token + `expiraEnSegundos: 120`; `POST /api/asistencias/qr` with a valid token creates a row (201), with an expired token returns 410, with a token for a client with no vigente membership returns 422 (same message the manual endpoint already gives), called twice same day returns 409.

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Extract `crearAsistencia`** from the current `POST` handler in `src/app/api/asistencias/route.js` into an exported async function taking `{id_cliente, metodo, id_personal}`, keeping every existing check (membership via `v_membresias_vigentes`, `limite_asistencias`, relies on `uq_asistencia_dia` for the once-a-day rule) — the existing manual `POST` becomes a thin wrapper that reads the body and calls this function.

- [x] **Step 4: Implement the three new routes** using `crearAsistencia` from Step 3; the QR endpoints sign/verify with a dedicated `QR_ASISTENCIA_SECRET` (plain `jose` `SignJWT`/`jwtVerify`, not through `clienteAuth.js`, since this token is single-purpose and short-lived, not a session).

- [x] **Step 5: Run existing `asistencias` tests + new tests to confirm no regression and all pass.**

Run: `npm test`

- [x] **Step 6: Commit**
```bash
git add src/app/api/cliente/asistencias src/app/api/cliente/asistencia-qr src/app/api/asistencias tests/cliente.asistencias.test.ts tests/asistencias.qr.test.ts
git commit -m "feat: add client attendance summary, QR generation, and staff QR-scan endpoint"
```

### Task 8: `Notificacion` model + `/api/cliente/notificaciones`

**Files:**
- Create: `src/lib/db/models/notificacion.js`
- Modify: `src/lib/db/models/index.js` (register model + `belongsTo Cliente`, guarded by the existing `if (!Modelo.associations.alias)` pattern per `ESTRUCTURA.md`)
- Create: `src/app/api/cliente/notificaciones/route.js` (GET)
- Create: `src/app/api/cliente/notificaciones/[id]/route.js` (PATCH, DELETE)
- Create: `src/app/api/cliente/notificaciones/marcar-todas-leidas/route.js` (PATCH)
- Test: `tests/cliente.notificaciones.test.ts`

**Interfaces:**
- Produces: `Notificacion` Sequelize model (`tableName: 'notificaciones'`), reusable later by the cron job that's out of scope here but will need it.

- [x] **Step 1: Write failing tests** for the 4 routes, including: PATCH/DELETE on a notification belonging to a *different* client's id returns 404 (Review Focus #3).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Define the model** mapping every column from `arena_gym_schema.sql`'s `notificaciones` table (§7.5 of the spec has the exact field list).

- [x] **Step 4: Implement the 4 handlers**, each scoping every query by `WHERE id_cliente = payload.id_cliente`.

- [x] **Step 5: Run to verify pass.**

- [x] **Step 6: Commit**
```bash
git add src/lib/db/models/notificacion.js src/lib/db/models/index.js src/app/api/cliente/notificaciones tests/cliente.notificaciones.test.ts
git commit -m "feat: add Notificacion model and /api/cliente/notificaciones routes"
```

### Task 9: Rutina activa/historial + cumplimiento (cliente)

**Files:**
- Create: `src/app/api/cliente/rutina-activa/route.js` (GET)
- Create: `src/app/api/cliente/rutinas/route.js` (GET, historial)
- Create: `src/app/api/cliente/registros-cumplimiento/route.js` (GET, POST)
- Test: `tests/cliente.rutina-cumplimiento.test.ts`

**Interfaces:**
- Consumes: `Rutina`, `RutinaEjercicio`, `Maquina`, `RegistroCumplimiento` models (already exist per Task 13's grep findings — verify exact names in `src/lib/db/models/index.js` before writing imports).
- Produces: the exact nested shape from spec §7.6 (`ejercicios[].maquina`, `.ultimo_cumplimiento`), consumed by Task 20's Flutter rutina screen.

- [x] **Step 1: Write failing tests**, including the Review Focus #3 case: `POST /api/cliente/registros-cumplimiento` with an `id_rutina_ejercicio` belonging to a rutina that is NOT the caller's own → 403 (per spec §7.6's example response), and one belonging to another client's active rutina → verify it's rejected the same way (don't let it 404 vs 403 inconsistently — pick 403 for both, since the id was supplied by the caller and the spec already names 403 for this).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Implement `GET /api/cliente/rutina-activa`** — `Rutina.findOne({ where: { id_cliente: payload.id_cliente, estado: 'ACTIVA' }, include: [{ model: RutinaEjercicio, as: '...', include: [{ model: Maquina, as: '...' }] }] })`; for each `rutina_ejercicio`, look up the most recent `registros_cumplimiento` row (one extra query or a correlated subquery — simplest: `RegistroCumplimiento.findOne({ where: { id_rutina_ejercicio }, order: [['fecha','DESC']] })` per exercise, acceptable at this data scale per RNF-01's ~5000-row ceiling). Return `null` body (200) if no `ACTIVA` rutina.

- [x] **Step 4: Implement `GET /api/cliente/rutinas`** — same include, `estado` not filtered (all of the client's own).

- [x] **Step 5: Implement `POST /api/cliente/registros-cumplimiento`** — look up the `RutinaEjercicio` by id, join up to its `Rutina`, verify `rutina.id_cliente === payload.id_cliente` AND `rutina.estado === 'ACTIVA'`; if not, 403; else create the `RegistroCumplimiento` row with the fields from spec §7.6.

- [x] **Step 6: Implement `GET /api/cliente/registros-cumplimiento?id_rutina_ejercicio=`** with the same ownership check before returning rows.

- [x] **Step 7: Run to verify pass.**

- [x] **Step 8: Commit**
```bash
git add src/app/api/cliente/rutina-activa src/app/api/cliente/rutinas src/app/api/cliente/registros-cumplimiento tests/cliente.rutina-cumplimiento.test.ts
git commit -m "feat: add client routine, history, and compliance endpoints"
```

### Task 10: Evaluaciones/Metas (cliente, read-only)

**Files:**
- Create: `src/app/api/cliente/evaluaciones/route.js` (GET)
- Create: `src/app/api/cliente/metas/route.js` (GET)
- Test: `tests/cliente.evaluaciones-metas.test.ts`

**Interfaces:**
- Consumes: existing `Evaluacion`, `Meta` models (already exist, confirmed in `src/app/api/evaluaciones/route.js`/`metas/route.js`).

- [x] **Step 1: Write failing tests** — list is scoped to `id_cliente = payload.id_cliente`, `fecha DESC` for evaluaciones / `created_at DESC` for metas; confirm `restricciones` is present in the evaluaciones response (Review Focus: a cliente GET that silently strips a field the spec names would be a quiet regression — assert the key exists, not just that the call succeeds).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Implement both GETs**, plain `findAll({ where: { id_cliente: payload.id_cliente }, order: [[...]] })`, no pagination (spec §7 intro: these lists are small, "lo mío").

- [x] **Step 4: Run to verify pass.**

- [x] **Step 5: Commit**
```bash
git add src/app/api/cliente/evaluaciones src/app/api/cliente/metas tests/cliente.evaluaciones-metas.test.ts
git commit -m "feat: add read-only client evaluaciones and metas endpoints"
```

## Phase 3 — Entrenador backend changes

### Task 11: `GET /api/clientes` field trim for `ENTRENADOR`

**Files:**
- Modify: `src/app/api/clientes/route.js` (GET)
- Test: `tests/clientes.entrenador-campos.test.ts`

**Interfaces:**
- Consumes: `verificarAuthPersonal` (already imported in this file for other handlers, if any — else add it to the GET).

- [x] **Step 1: Write failing test** — `GET /api/clientes` called with an `ENTRENADOR`-only token returns rows with only `id_cliente, nombre, apellido, foto_perfil_url, activo` plus a computed `consentimiento_vigente: boolean`, and asserts `telefono`, `email`, `fecha_nacimiento` are **absent** from each row; called with `ADMIN`/`RECEPCION` still returns the full existing shape (no regression for staff).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Implement** — in the GET handler, call `verificarAuthPersonal(request)` to get `payload` (if not already done for this route), and when `payload.roles` contains `'ENTRENADOR'` and neither `'ADMIN'` nor `'RECEPCION'`, pass an `attributes` option to `listarPaginado`/the underlying query restricting columns to the minimal set, and map each row to add `consentimiento_vigente` instead of the raw `consentimiento_at`/`consentimiento_revocado_at` columns.

- [x] **Step 4: Run to verify pass.**

- [x] **Step 5: Commit**
```bash
git add src/app/api/clientes/route.js tests/clientes.entrenador-campos.test.ts
git commit -m "feat: trim GET /api/clientes fields for ENTRENADOR-only callers"
```

### Task 12: Resumen de cliente (ficha del entrenador)

**Files:**
- Create: `src/app/api/clientes/[id]/resumen/route.js` (GET)
- Test: `tests/clientes.resumen.test.ts`

**Interfaces:**
- Consumes: `Evaluacion`, `Meta`, `Rutina` models.

- [x] **Step 1: Write failing test** — returns `{ ultima_evaluacion, metas_activas: [], rutina_activa, consentimiento_vigente }` for a client with data; returns nulls/empty array for one with none; `exigirRol(['ADMIN','ENTRENADOR'])`.

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Implement** — 4 small queries (or `Promise.all`), no new model needed.

- [x] **Step 4: Run to verify pass.**

- [x] **Step 5: Commit**
```bash
git add src/app/api/clientes/[id]/resumen tests/clientes.resumen.test.ts
git commit -m "feat: add client summary endpoint for entrenador ficha screen"
```

### Task 13: `POST /api/rutinas` — archive-anterior + notify + `origen IA_REVISADA`

**Files:**
- Modify: `src/app/api/rutinas/route.js:40-119`
- Test: `tests/rutinas.asignacion.test.ts`

**Interfaces:**
- Consumes: `Notificacion` model (Task 8).
- Produces: `POST /api/rutinas` now accepts `origen?: 'MANUAL'|'IA_REVISADA'` (default `'MANUAL'`) and `id_propuesta?: number`; the one caller this plan adds in Task 14 relies on this.

- [x] **Step 1: Write failing test** — client has an existing `ACTIVA` rutina; `POST /api/rutinas` with valid data for the same client succeeds (201), the OLD rutina's `estado` is now `'ARCHIVADA'` with `fecha_fin` set, the NEW one is `'ACTIVA'`, and a `notificaciones` row with `tipo: 'RUTINA_ASIGNADA'` exists for that client. Also: calling it twice in a row with the same `id_cliente`/`fecha` doesn't create two notifications with colliding `clave_dedup` (pick a dedup key scheme, e.g. `RUTINA-<id_rutina>`, and assert the second call either reuses or the unique constraint is handled gracefully — define this in the step, don't leave it open).

- [x] **Step 2: Run to verify fail** (confirms the documented gap from the spec).

- [x] **Step 3: Implement** — inside the existing `sequelize.transaction()`, before creating the new `Rutina`, `await Rutina.update({ estado: 'ARCHIVADA', fecha_fin: hoy }, { where: { id_cliente, estado: 'ACTIVA' }, transaction: t })`; accept `origen`/`id_propuesta` from the body (default `'MANUAL'`, `null`); after `RutinaEjercicio.bulkCreate`, `await Notificacion.create({ id_cliente, tipo: 'RUTINA_ASIGNADA', titulo: '...', mensaje: '...', clave_dedup: \`RUTINA-ASIGNADA-${rutinaCreada.id_rutina}\` }, { transaction: t })`.

- [x] **Step 4: Run to verify pass, and run the full suite for regressions on the existing manual-creation tests.**

Run: `npm test`

- [x] **Step 5: Commit**
```bash
git add src/app/api/rutinas/route.js tests/rutinas.asignacion.test.ts
git commit -m "fix: archive previous active rutina and notify client on new assignment (RN-12)"
```

### Task 14: Propuestas de rutina (Gemini)

**Files:**
- Create: `src/lib/db/models/propuestaRutina.js`
- Modify: `src/lib/db/models/index.js`
- Create: `src/lib/gemini/proponerRutina.js` (the single Gemini call + JSON-schema validation)
- Create: `src/app/api/propuestas-rutina/route.js` (POST, GET)
- Create: `src/app/api/propuestas-rutina/[id]/route.js` (GET)
- Create: `src/app/api/propuestas-rutina/[id]/revisar/route.js` (PATCH)
- Test: `tests/propuestas-rutina.test.ts`

**Interfaces:**
- Consumes: `Evaluacion` model, `Maquina` model, `Rutina`-creation path from Task 13 (the `revisar` handler on `ACEPTAR`/`MODIFICAR` calls the same creation logic — either by calling the exported function from Task 13's route, or duplicating the minimal transaction; prefer extracting Task 13's transaction body into an exported `asignarRutina({id_cliente, id_entrenador, nombre, objetivo, origen, id_propuesta, ejercicios}, t?)` helper both routes call, decided here since Task 13 doesn't yet know this caller exists).
- Produces: `PropuestaRutina` model + the 4 endpoints.

- [x] **Step 1: Write failing tests**, including Review Focus #5: `POST /api/propuestas-rutina` for a client with no vigente consentimiento → the attempt to create the `propuestas_rutina` row hits `fn_exigir_consentimiento` → must surface as 422 with the trigger's message (not 500); mock/stub the Gemini call (don't hit the real API in tests — inject a fake `proponerRutina` via a test double or an env flag that makes `src/lib/gemini/proponerRutina.js` return a canned valid response when `NODE_ENV==='test'`, decide and document whichever one you pick here since no existing test in this repo calls an external API yet).

- [x] **Step 2: Run to verify fail.**

- [x] **Step 3: Define `PropuestaRutina` model** from the exact `propuestas_rutina` columns in `arena_gym_schema.sql:317-336`.

- [x] **Step 4: Implement `src/lib/gemini/proponerRutina.js`** — one function `proponerRutina(perfilAnonimizado, catalogoMaquinasOperativas): Promise<{valido: boolean, rutina?: {...}, error?: string}>`; builds the anonymized profile from the evaluación (no nombre/apellido/CI/telefono/email/id_cliente — the CHECK constraint enforces this at the DB level as a backstop), calls Gemini once, validates the JSON response against: known+operativa `id_maquina`s, series 1-10, repeticiones 1-100, días ≤ evaluación's `dias_disponibles`.

- [x] **Step 5: Implement `POST /api/propuestas-rutina`** — looks up the evaluación, builds the profile, calls `proponerRutina`, saves `PENDIENTE` (valid) or `ERROR_IA` (invalid) with `respuestaErrorDb` wrapping the DB insert so a missing-consent trigger error surfaces as 422.

- [x] **Step 6: Implement the GET list/detail routes.**

- [x] **Step 7: Implement `PATCH /api/propuestas-rutina/:id/revisar`** — on `RECHAZAR`, require `motivo_rechazo`, set `estado`, `id_revisor`, `fecha_revision`; on `ACEPTAR`/`MODIFICAR`, additionally call the `asignarRutina` helper (origen `'IA_REVISADA'`, `id_propuesta: id`) with either the proposal's own ejercicios (`ACEPTAR`) or the ones supplied in the body (`MODIFICAR`).

- [x] **Step 8: Run to verify pass.**

- [x] **Step 9: Commit**
```bash
git add src/lib/db/models/propuestaRutina.js src/lib/db/models/index.js src/lib/gemini/proponerRutina.js src/app/api/propuestas-rutina tests/propuestas-rutina.test.ts
git commit -m "feat: add AI routine proposal request/review/assign flow"
```

## Phase 4 — Flutter app: core + client mode

> **Estado (2026-11-27):** Fases 0–3 (Tareas 1–14, backend en este repo)
> completas y commiteadas. Las Tareas 15–20 crean `apkarenagym`, un repo
> Flutter nuevo y separado — fuera del alcance de esta sesión en
> `Gimnasioarena`; quedan pendientes para cuando se trabaje ese repo.

### Task 15: `flutter create` + theme + core services

**Files:**
- Create: `apkarenagym/` (via `flutter create`)
- Create: `apkarenagym/lib/theme/app_theme.dart` (ported from `arenagymapk/lib/theme/app_theme.dart`, unchanged — spec confirms byte-identical palette)
- Create: `apkarenagym/lib/config/api_config.dart`
- Create: `apkarenagym/lib/services/api_exception.dart` (straight copy)
- Create: `apkarenagym/lib/services/auth_storage.dart` (adapt key names, same two-session shape as `arenagymapk`'s)
- Create: `apkarenagym/lib/widgets/app_card.dart`, `apkarenagym/lib/widgets/calendario_mensual.dart` (straight copy, no field changes — pure UI)

**Interfaces:**
- Produces: `ApiConfig.baseUrl` (reads `const String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:3002/api')` — confirm port against `package.json`'s `dev` script, which runs on `3002`, not `3000`/`3001` as earlier drafts guessed), `AuthStorage.instance` with `saveToken/readToken/clearToken` (cliente) and `saveAdminToken/readAdminToken/clearAdminToken` (entrenador) — every later Flutter task depends on these two names.

- [ ] **Step 1: Run `flutter create apkarenagym`** in `C:\Users\Daniel\Desktop\AREAGYMULTVER\apkarenagym` (parent dir already exists, empty — confirm it's still empty before running, since `docs/` was added in the spec phase).

- [ ] **Step 2: Add dependencies to `pubspec.yaml`**: `http`, `flutter_secure_storage`, `qr_flutter` (for displaying the attendance QR), `intl` (for `America/La_Paz`-correct date formatting) — match versions `arenagymapk/pubspec.yaml` already pins where overlapping.

- [ ] **Step 3: Copy `app_theme.dart`, `app_card.dart`, `calendario_mensual.dart` verbatim** (no field translation needed — pure UI, confirmed in spec §12).

- [ ] **Step 4: Write `api_config.dart`** with `baseUrl` via `String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:3002/api')`.

- [ ] **Step 5: Write `auth_storage.dart`** with the same key/method shape as `arenagymapk`'s (Interfaces block above).

- [ ] **Step 6: Write `api_exception.dart`** (identical to `arenagymapk`'s).

- [ ] **Step 7: Run `flutter analyze`**

Expected: no errors (only the default `flutter create` template + these additions exist so far).

- [ ] **Step 8: Commit**
```bash
cd apkarenagym && git init && git add -A && git commit -m "chore: scaffold apkarenagym with theme, config, and core services"
```

### Task 16: Models for auth/perfil/membresía

**Files:**
- Create: `apkarenagym/lib/models/cliente.dart`, `apkarenagym/lib/models/membresia_activa.dart`, `apkarenagym/lib/models/consentimiento.dart`, `apkarenagym/lib/models/personal.dart`

**Interfaces:**
- Produces: `Cliente.fromJson`, `MembresiaActiva.fromJson`, `Consentimiento.fromJson`, `Personal.fromJson` — exact field names per spec §8's mapping table (`idCliente`, `fotoPerfilUrl`, `createdAt`, `plan`, `idPersonal`, `roles: List<String>`).

- [ ] **Step 1: Write each model's `fromJson` factory** reading the real column names from spec §7.3's JSON example, exposing the Dart field names from spec §8's mapping table. No step 2+ test here — these are pure data classes; their correctness is exercised by Task 17's `ApiService` tests below.

- [ ] **Step 2: Run `flutter analyze`.**

- [ ] **Step 3: Commit**
```bash
git add lib/models
git commit -m "feat: add Cliente, MembresiaActiva, Consentimiento, Personal models"
```

### Task 17: `ApiService` — auth + perfil + consentimiento methods

**Files:**
- Create: `apkarenagym/lib/services/api_service.dart`
- Test: `apkarenagym/test/api_service_test.dart`

**Interfaces:**
- Produces: `ApiService.instance.loginCliente/activarCuenta/loginPersonal/obtenerPerfil/aceptarConsentimiento/revocarConsentimiento` — every later screen task calls these by these exact names.

- [ ] **Step 1: Write a test using a mocked `http.Client`** (the `http` package's `MockClient` from `package:http/testing.dart`) asserting `loginCliente` POSTs to `$baseUrl/cliente/login` with `{telefono, password}` and returns the token+Cliente on 200, throws `ApiException` with `isUnauthorized` true on 401.

- [ ] **Step 2: Run test to verify it fails** (`flutter test test/api_service_test.dart`).

- [ ] **Step 3: Implement `ApiService`** following `arenagymapk`'s structure (`_guarded`, `_decodeOrThrow`, `_authHeaders`/`_adminAuthHeaders`) but pointed at the new endpoints from spec §7.1-§7.3: `loginCliente`, `activarCuenta`, `loginPersonal` (calls `POST /personal/login`, note: NOT under `/cliente`), `obtenerPerfil`, `actualizarPerfil`, `obtenerConsentimiento`, `aceptarConsentimiento`, `revocarConsentimiento`.

- [ ] **Step 4: Run test to verify it passes.**

- [ ] **Step 5: Commit**
```bash
git add lib/services/api_service.dart test/api_service_test.dart
git commit -m "feat: add ApiService auth/perfil/consentimiento methods"
```

### Task 18: Login + Activar cuenta + AuthGate + Perfil/Inicio screens

**Files:**
- Create: `apkarenagym/lib/screens/login_screen.dart` (Cliente/Personal `SegmentedButton`, same structure as `arenagymapk`'s)
- Create: `apkarenagym/lib/screens/activar_cuenta_screen.dart`
- Create: `apkarenagym/lib/screens/auth_gate.dart`
- Create: `apkarenagym/lib/screens/cliente/inicio_tab.dart` (membresía card + QR shortcut)
- Create: `apkarenagym/lib/screens/cliente/perfil_tab.dart`
- Create: `apkarenagym/lib/screens/cliente/consentimiento_screen.dart`
- Create: `apkarenagym/lib/screens/cliente/home_shell.dart` (bottom nav: Inicio/Rutina/Progreso/Avisos/Perfil — Rutina/Progreso/Avisos are placeholders until Tasks 19-20)

**Interfaces:**
- Consumes: `ApiService` (Task 17), `AuthStorage` (Task 15), `Cliente`/`MembresiaActiva`/`Consentimiento` models (Task 16).

- [ ] **Step 1: Port `login_screen.dart`** from `arenagymapk`, changing: the "Entrenador" branch now calls `ApiService.instance.loginPersonal`, checks `administrativo.roles.contains('ENTRENADOR')` client-side before navigating (per spec §4.2's table — if it's a personal token without `ENTRENADOR`, show "Tu rol usa el panel web" and don't save a session), and don't save a cliente session in that branch.

- [ ] **Step 2: Port `activar_cuenta_screen.dart`** with the 3-field form (`telefono`, `codigo`, `password`) per spec §7.1.

- [ ] **Step 3: Port `auth_gate.dart`**, adding a check: after a cliente session validates via `obtenerPerfil()`, read `perfil.consentimiento.vigente`; if `false`, still navigate to `HomeShell` (spec §6: client can use the rest of the app with a visible warning in Perfil) but set a flag `HomeShell` reads to show that warning banner.

- [ ] **Step 4: Write `inicio_tab.dart`** showing membership days-left/asistencias-usadas (reuse `AppCard`) and a button to the QR screen (built in Task 19).

- [ ] **Step 5: Write `consentimiento_screen.dart`** — shows `texto`, an "Aceptar" button (calls `aceptarConsentimiento`) and, if already accepted, a "Revocar" button with a confirm dialog.

- [ ] **Step 6: Write `perfil_tab.dart`** — editable `telefono`/`email`, and the consent-not-accepted warning banner from Step 3.

- [ ] **Step 7: Write `home_shell.dart`** with the 5-tab `BottomNavigationBar`.

- [ ] **Step 8: Run `flutter analyze`.**

- [ ] **Step 9: Manually verify against the running backend**: start Gimnasioarena (`npm run dev`), run `apkarenagym` with `--dart-define=API_BASE_URL=http://10.0.2.2:3002/api` in an Android emulator, activate a seeded test client, log in, confirm perfil/membresía render, accept and revoke consent.

- [ ] **Step 10: Commit**
```bash
git add lib/screens
git commit -m "feat: add login, activation, consent, and client home shell screens"
```

## Phase 5 — Flutter: Asistencias/QR, Notificaciones, Rutina/Cumplimiento, Progreso (client)

### Task 19: Asistencias + QR

**Files:**
- Create: `apkarenagym/lib/screens/cliente/asistencias_calendario_tab.dart` (port, adapt field names)
- Create: `apkarenagym/lib/screens/cliente/mi_qr_screen.dart` (port, using `qr_flutter`, re-fetches token before the 120s expiry)
- Modify: `apkarenagym/lib/services/api_service.dart` (add `obtenerAsistencias`, `obtenerTokenAsistenciaQr`)

- [ ] **Step 1: Add the 2 `ApiService` methods**, mirroring `arenagymapk`'s (same JSON shape, confirmed unchanged in spec §7.4).
- [ ] **Step 2: Port the two screens**, wiring the QR screen's auto-refresh timer to `expiraEnSegundos - 10` (refresh 10s before expiry, same margin `arenagymapk` likely used — check if it had a specific value; if not documented, 10s is this task's call).
- [ ] **Step 3: `flutter analyze`.**
- [ ] **Step 4: Manual verification**: generate a QR in the emulator, call `curl -X POST .../api/asistencias/qr -d '{"token":"<copied>"}'` with a staff token, confirm 201 and that a second call same day 409s.
- [ ] **Step 5: Commit**
```bash
git add lib/screens/cliente/asistencias_calendario_tab.dart lib/screens/cliente/mi_qr_screen.dart lib/services/api_service.dart
git commit -m "feat: add attendance summary and QR screens"
```

### Task 20: Notificaciones + Rutina/Cumplimiento + Progreso (lectura)

**Files:**
- Create: `apkarenagym/lib/models/notificacion.dart`, `rutina_activa.dart`, `evaluacion.dart`, `meta.dart` (field names per spec §8)
- Create: `apkarenagym/lib/screens/cliente/notificaciones_tab.dart`
- Create: `apkarenagym/lib/screens/cliente/rutina_tab.dart` (groups `ejercicios` by `dia` — spec §7.6/§8: "Día 1, Día 2…", not weekday names; a day-selector defaulting to the day after the last one with a cumplimiento record)
- Create: `apkarenagym/lib/screens/cliente/progreso_tab.dart` (read-only list of evaluaciones + metas, no charts/photos — explicitly deferred)
- Modify: `apkarenagym/lib/services/api_service.dart` (add the remaining cliente GET/PATCH/POST methods from spec §7.5-§7.8)

- [ ] **Step 1: Write the 4 models.**
- [ ] **Step 2: Add the `ApiService` methods.**
- [ ] **Step 3: Port/write the 3 screens.**
- [ ] **Step 4: `flutter analyze`.**
- [ ] **Step 5: Manual verification**: mark an exercise as completed in the rutina screen, confirm `GET /api/cliente/registros-cumplimiento?id_rutina_ejercicio=` (via curl) shows it; confirm the progreso tab lists a seeded evaluación's measurements including `restricciones`.
- [ ] **Step 6: Commit**
```bash
git add lib/models lib/screens/cliente/notificaciones_tab.dart lib/screens/cliente/rutina_tab.dart lib/screens/cliente/progreso_tab.dart lib/services/api_service.dart
git commit -m "feat: add notifications, routine/compliance, and read-only progress screens"
```

## Phase 6 — Flutter: Entrenador mode

### Task 21: Entrenador home + clientes list + ficha (resumen)

**Files:**
- Create: `apkarenagym/lib/screens/entrenador/entrenador_home.dart` (bottom nav: Clientes/Propuestas pendientes/Máquinas/Perfil)
- Create: `apkarenagym/lib/screens/entrenador/buscar_cliente_screen.dart` (port, uses the trimmed `GET /api/clientes` fields per spec §4.2)
- Create: `apkarenagym/lib/screens/entrenador/ficha_cliente_screen.dart` (tabs: Resumen/Evaluaciones/Metas/Rutina/Cumplimiento — Resumen only in this task, the rest placeholders)
- Modify: `apkarenagym/lib/services/api_service.dart` (add `loginPersonal` admin-header methods, `getClientesEntrenador`, `getResumenCliente`)

- [ ] **Step 1: Add the `ApiService` methods** under the existing `_adminAuthHeaders` pattern from `arenagymapk`.
- [ ] **Step 2: Write the 3 screens.**
- [ ] **Step 3: `flutter analyze`.**
- [ ] **Step 4: Manual verification**: log in as the seeded `entrenador1` (ESTRUCTURA.md's `scripts/seed.mjs` user), confirm the clientes list shows only minimal fields and a client's ficha shows their resumen.
- [ ] **Step 5: Commit**
```bash
git add lib/screens/entrenador/entrenador_home.dart lib/screens/entrenador/buscar_cliente_screen.dart lib/screens/entrenador/ficha_cliente_screen.dart lib/services/api_service.dart
git commit -m "feat: add entrenador home, client search, and ficha summary screens"
```

### Task 22: Entrenador: evaluaciones + metas (crear/editar)

**Files:**
- Create: `apkarenagym/lib/screens/entrenador/nueva_evaluacion_screen.dart` (fields per spec §7.7: medidas, enfoque ENUM dropdown, dias_disponibles 1-7, minutos_por_sesion 15-240, restricciones, observaciones)
- Create: `apkarenagym/lib/screens/entrenador/metas_cliente_screen.dart` (list + create form, tipo_medida ENUM dropdown)
- Modify: `apkarenagym/lib/services/api_service.dart` (`crearEvaluacion`, `getEvaluacionesDeCliente`, `crearMeta`, `actualizarMeta`)

- [ ] **Step 1: Add the `ApiService` methods.**
- [ ] **Step 2: Write the 2 screens**, surfacing a 422 response's `error` text verbatim when the client has no vigente consentimiento (Review Focus #5 — the ficha should also disable the "nueva evaluación" button up front when `resumen.consentimiento_vigente` is false, per spec §6 step 2, with the 422 path as the backstop if it's clicked anyway via a race).
- [ ] **Step 3: `flutter analyze`.**
- [ ] **Step 4: Manual verification**: create an evaluación for a consented client (succeeds), attempt one for a non-consented client (shows the trigger's message), create two metas of the same `tipo_medida` for one client (second attempt shows a readable "ya tiene una meta activa" message, not a raw 409 body).
- [ ] **Step 5: Commit**
```bash
git add lib/screens/entrenador/nueva_evaluacion_screen.dart lib/screens/entrenador/metas_cliente_screen.dart lib/services/api_service.dart
git commit -m "feat: add entrenador evaluation and goal-setting screens"
```

### Task 23: Entrenador: asignar rutina manual

**Files:**
- Create: `apkarenagym/lib/screens/entrenador/catalogo_maquinas_screen.dart` (replaces old `catalogo_ejercicios_screen.dart`, reads `GET /api/maquinas`)
- Create: `apkarenagym/lib/screens/entrenador/editor_rutina_screen.dart` (pick máquinas, day 1-7, orden, series, repeticiones, descanso, notas; submits the whole `ejercicios[]` array in one `POST /api/rutinas` call, matching the existing endpoint's all-at-once shape — NOT one call per exercise)
- Modify: `apkarenagym/lib/services/api_service.dart` (`getMaquinas`, `crearRutina`)

- [ ] **Step 1: Add the 2 `ApiService` methods.**
- [ ] **Step 2: Write the 2 screens.**
- [ ] **Step 3: `flutter analyze`.**
- [ ] **Step 4: Manual verification**: assign a rutina to a client who already has one active; confirm (via curl `GET /api/rutinas?id_cliente=`, if that filter exists, or the client app's rutina tab) that the old one shows `ARCHIVADA` and the new one `ACTIVA`, and that a `RUTINA_ASIGNADA` notification appears in the client's Avisos tab.
- [ ] **Step 5: Commit**
```bash
git add lib/screens/entrenador/catalogo_maquinas_screen.dart lib/screens/entrenador/editor_rutina_screen.dart lib/services/api_service.dart
git commit -m "feat: add machine catalog and manual routine assignment screens"
```

### Task 24: Entrenador: propuestas con IA

**Files:**
- Create: `apkarenagym/lib/screens/entrenador/propuestas_pendientes_screen.dart`
- Create: `apkarenagym/lib/screens/entrenador/revisar_propuesta_screen.dart` (aceptar/modificar/rechazar + rúbrica)
- Modify: `apkarenagym/lib/services/api_service.dart` (`solicitarPropuesta`, `getPropuestas`, `getPropuesta`, `revisarPropuesta`)

- [ ] **Step 1: Add the 4 `ApiService` methods.**
- [ ] **Step 2: Write the 2 screens.**
- [ ] **Step 3: `flutter analyze`.**
- [ ] **Step 4: Manual verification**: request a proposal for a consented, evaluated client; accept it; confirm it becomes the client's active rutina with `origen: IA_REVISADA`; reject a different one without a `motivo` and confirm the form blocks submission client-side (the backend already requires it per the CHECK constraint, but the UI should fail fast).
- [ ] **Step 5: Commit**
```bash
git add lib/screens/entrenador/propuestas_pendientes_screen.dart lib/screens/entrenador/revisar_propuesta_screen.dart lib/services/api_service.dart
git commit -m "feat: add AI routine proposal review and assignment screens"
```

---

## Self-Review Notes (for whoever executes this plan)

- **Coverage**: every spec §7 endpoint has a task (7.1→Task 4, 7.2→Task 5, 7.3→Task 6, 7.4→Task 7, 7.5→Task 8, 7.6→Task 9, 7.7/7.8→Task 10, 7.9→Task 14, 7.10→Tasks 11-12-13). Every spec §12 screen has a Flutter task (Tasks 18-24). The spec's §5 security list maps to Tasks 2/3/4/7. §10 (RN list) is exercised across Tasks 4, 5, 9, 13, 14, 7 respectively — no RN is untested.
- **Known open call, not re-litigated here**: Task 14 Step 1 picks a way to avoid calling the real Gemini API in tests (env-flag stub) because no existing test in this codebase calls an external API — the executor should confirm this against whatever `GEMINI_API_KEY` story exists in `.env.local` before writing it, since that's infrastructure this plan doesn't control.
- **Dependency order matters**: Tasks 1-14 (backend) must all land before the matching Flutter task is more than UI scaffolding, because every Flutter task's "manual verification" step calls the real backend. Within backend, Task 13 must land before Task 14 (propuestas' accept path calls Task 13's `asignarRutina` helper).
