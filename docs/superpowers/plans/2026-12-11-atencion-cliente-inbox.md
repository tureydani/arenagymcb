# Bandeja de Atención al Cliente — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the table + modal "Atención al cliente" screen with a two-column support-inbox (conversation list + open chat panel), backed by minimal backend additions: Telegram contact name, last-message preview, and live counts per estado.

**Architecture:** Three small backend additions behind the existing `GET /api/atencion-cliente` endpoint (contact name captured in the webhook, last-message preview + per-estado counts + single-id lookup added to `listarConversaciones`), then a frontend rewrite of `AtencionClientePageClient.tsx` into an orchestrator that composes two new presentational components (`BandejaConversaciones`, `PanelChat`) plus two pure helper modules (`tiempoRelativo`, `reconciliarEstadoPanel`) that carry the logic worth unit-testing. No new tables, no WebSocket/SSE, no read/unread tracking.

**Tech Stack:** Next.js App Router (route handlers), Sequelize/Postgres, React (client components), Tailwind (CSS vars already in `globals.css`), Vitest for backend/pure-logic tests (no component test infra in this repo — frontend verified manually in the browser).

**Spec:** `docs/superpowers/specs/2026-12-11-atencion-cliente-inbox-design.md`

## Global Constraints

- Polling interval stays `15000` ms (`REFETCH_MS`), reused for both the list and the open panel. No WebSocket/SSE.
- No read/unread tracking per message (no schema change for that). No "quick replies" templates. No push notifications/sound.
- Color per estado reuses existing tokens only: `PENDIENTE_RECEPCION` → `--warning`, `ATENDIDA_HUMANO` → `--accent`, `IA_ACTIVA` → `--text-secondary`, `CERRADA` → no color / `--surface-border`. No new palette.
- `conversaciones.nombre_contacto` is nullable, no backfill for existing rows.
- Per-estado counts (`conteos`) only include `PENDIENTE_RECEPCION`, `ATENDIDA_HUMANO`, `IA_ACTIVA` — `CERRADA` is never counted in the header.
- Message preview is truncated to ~80 characters in the frontend, not in SQL.
- Tabs, in order: Pendientes (`PENDIENTE_RECEPCION`), En atención (`ATENDIDA_HUMANO`), IA (`IA_ACTIVA`), Cerradas (`CERRADA`), Todas (no filter) — same five options the current `<select>` has, as tabs instead.
- Search filters client-side over the already-loaded page of rows (by `nombre_contacto` or `chat_id`), no new backend search param.

## Review Focus

- A conversation created before the migration has `nombre_contacto = NULL` — the list must show the `chat_id` as fallback, never "null" or a blank line.
- A brand-new conversation with zero messages yet (just derived/created) has no last message — the preview must show a neutral placeholder, not crash or show "undefined".
- Searching text that matches nothing must show an empty-state message, not a blank list indistinguishable from "still loading".
- Switching tabs quickly (before the previous tab's fetch resolves) must not let a stale response from the old tab overwrite the rows of the tab now showing.
- While the reconciliation poll reports the open conversation was reassigned or closed by someone else, the message input and action buttons must be disabled — the receptionist must not be able to send a message into a conversation that is no longer theirs.

---

### Task 1: Migration — `nombre_contacto` column

**Files:**
- Create: `scripts/migrations/2026-12-11-conversaciones-nombre-contacto.sql`
- Modify: `src/lib/db/models/conversacion.js`

**Interfaces:**
- Produces: `Conversacion` model gains attribute `nombre_contacto: string | null`, available on every `Conversacion` instance and in every `.get({ plain: true })` result used by `listarConversaciones`.

- [ ] **Step 1: Write the migration SQL**

```sql
-- Nombre de contacto de Telegram (first_name + last_name, o @username de
-- respaldo), capturado por el webhook. Nullable: sin backfill para
-- conversaciones existentes.
ALTER TABLE conversaciones ADD COLUMN nombre_contacto VARCHAR(255);
```

- [ ] **Step 2: Apply the migration to the dev database**

Confirm with the user before running DDL against the shared dev database (per `src/lib/db/sequelize.js`, it's a remote Postgres, not purely local). Run the SQL file against it (e.g. `psql` with the connection values from `.env.local`, or whatever client the user already uses for the other pending migration in this worktree).

- [ ] **Step 3: Add `nombre_contacto` to the Sequelize model**

In `src/lib/db/models/conversacion.js`, add `nombre_contacto: DataTypes.STRING` to the `Conversacion.init` attributes object, next to `chat_id`.

- [ ] **Step 4: Verify**

Run: `npm test -- tests/atencion-cliente.modelos.test.ts`
Expected: PASS (existing model tests still pass; the new column being nullable doesn't break any existing `Conversacion.create` call in the test helpers).

- [ ] **Step 5: Commit**

```bash
git add scripts/migrations/2026-12-11-conversaciones-nombre-contacto.sql src/lib/db/models/conversacion.js
git commit -m "feat: agregar columna nombre_contacto a conversaciones"
```

---

### Task 2: Backend — preview, counts, and single-id lookup in `listarConversaciones`

**Files:**
- Create: `src/lib/db/ultimosMensajesPorConversacion.js`
- Create: `src/lib/db/contarConversacionesPorEstado.js`
- Modify: `src/lib/db/listarConversaciones.js`
- Modify: `src/app/api/atencion-cliente/route.js`
- Test: `tests/atencion-cliente.listar.test.ts` (new)

**Interfaces:**
- Consumes: `Conversacion`, `Mensaje`, `Personal` models from `@/lib/db/models`; `sequelize` default export from `@/lib/db/sequelize`.
- Produces:
  - `ultimosMensajesPorConversacion(ids: number[]): Promise<Map<number, { emisor: string; contenido: string }>>` — one entry per id that has at least one message, absent otherwise.
  - `contarConversacionesPorEstado(): Promise<{ PENDIENTE_RECEPCION: number; ATENDIDA_HUMANO: number; IA_ACTIVA: number }>` — always all three keys present, `0` if none.
  - `listarConversaciones({ estado, id, page, limit })` — same return shape as today (`{ data, total, page, limit }`) plus a new `conteos` field (the object above), and each row in `data` gains `ultimo_mensaje: { emisor, contenido } | null`. When `id` is given, `estado`/`page`/`limit` are ignored and the result is the single matching row (or `data: []`, `total: 0` if it doesn't exist) — used by the frontend to re-fetch the currently open conversation regardless of which tab is active.
  - `GET /api/atencion-cliente` now also accepts `?id=<id_conversacion>` (same auth/permission gate as today) and passes it through to `listarConversaciones`.

- [ ] **Step 1: Write the failing test for `ultimosMensajesPorConversacion`**

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { Mensaje } from '@/lib/db/models';
import { ultimosMensajesPorConversacion } from '@/lib/db/ultimosMensajesPorConversacion';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

afterAll(async () => {
  await limpiarConversacionesDePrueba();
});

describe('ultimosMensajesPorConversacion', () => {
  it('devuelve solo el mensaje mas reciente por conversacion, y nada para una sin mensajes', async () => {
    const con = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idCon = con.get('id_conversacion') as number;
    const vacia = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idVacia = vacia.get('id_conversacion') as number;

    await Mensaje.create({ id_conversacion: idCon, emisor: 'CLIENTE', contenido: 'primero', fecha_hora: new Date(Date.now() - 1000) });
    await Mensaje.create({ id_conversacion: idCon, emisor: 'BOT', contenido: 'segundo', fuente: 'IA', fecha_hora: new Date() });

    const resultado = await ultimosMensajesPorConversacion([idCon, idVacia]);

    expect(resultado.get(idCon)).toEqual({ emisor: 'BOT', contenido: 'segundo' });
    expect(resultado.has(idVacia)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/atencion-cliente.listar.test.ts`
Expected: FAIL with "ultimosMensajesPorConversacion is not a function" (module doesn't exist yet).

- [ ] **Step 3: Implement `ultimosMensajesPorConversacion` in `src/lib/db/ultimosMensajesPorConversacion.js`**

Use `DISTINCT ON (id_conversacion)` ordered by `id_conversacion, fecha_hora DESC` via `sequelize.query` with `QueryTypes.SELECT` and an `ids` replacement (same raw-query style as `src/lib/gemini/atencionCliente/tools/humano.js`). Return a `Map` keyed by `id_conversacion`. Empty `ids` array returns an empty `Map` without querying.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/atencion-cliente.listar.test.ts`
Expected: PASS

- [ ] **Step 5: Write the failing test for `contarConversacionesPorEstado`**

```ts
describe('contarConversacionesPorEstado', () => {
  it('cuenta PENDIENTE_RECEPCION, ATENDIDA_HUMANO e IA_ACTIVA, y nunca CERRADA', async () => {
    await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO' });
    await crearConversacionDePrueba({ estado: 'CERRADA' });

    const conteos = await contarConversacionesPorEstado();

    expect(conteos.PENDIENTE_RECEPCION).toBeGreaterThanOrEqual(1);
    expect(conteos.ATENDIDA_HUMANO).toBeGreaterThanOrEqual(1);
    expect(conteos.IA_ACTIVA).toBeGreaterThanOrEqual(0);
    expect(Object.keys(conteos).sort()).toEqual(['ATENDIDA_HUMANO', 'IA_ACTIVA', 'PENDIENTE_RECEPCION']);
  });
});
```

(Uses `toBeGreaterThanOrEqual` instead of an exact count because the table isn't exclusively owned by this test file — other tests may leave rows behind.)

- [ ] **Step 6: Run test to verify it fails, then implement `contarConversacionesPorEstado` in `src/lib/db/contarConversacionesPorEstado.js`**

`SELECT estado, COUNT(*)::int AS total FROM conversaciones WHERE estado IN ('PENDIENTE_RECEPCION','ATENDIDA_HUMANO','IA_ACTIVA') GROUP BY estado`, folded into the fixed-key object (defaulting absent states to `0`).

- [ ] **Step 7: Run test to verify it passes**

Run: `npm test -- tests/atencion-cliente.listar.test.ts`
Expected: PASS

- [ ] **Step 8: Write the failing tests for `listarConversaciones`'s new fields and `id` lookup**

```ts
describe('listarConversaciones — preview, conteos, id', () => {
  it('cada fila trae ultimo_mensaje, y conteos trae las tres claves', async () => {
    const con = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    const idCon = con.get('id_conversacion') as number;
    await Mensaje.create({ id_conversacion: idCon, emisor: 'CLIENTE', contenido: 'hola', fecha_hora: new Date() });

    const resultado = await listarConversaciones({ estado: 'PENDIENTE_RECEPCION', page: 1, limit: 20 });

    const fila = resultado.data.find((f: { id_conversacion: number }) => f.id_conversacion === idCon);
    expect(fila.ultimo_mensaje).toEqual({ emisor: 'CLIENTE', contenido: 'hola' });
    expect(Object.keys(resultado.conteos).sort()).toEqual(['ATENDIDA_HUMANO', 'IA_ACTIVA', 'PENDIENTE_RECEPCION']);
  });

  it('con id devuelve solo esa conversacion, ignorando estado/page', async () => {
    const con = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idCon = con.get('id_conversacion') as number;

    const resultado = await listarConversaciones({ id: idCon, estado: 'PENDIENTE_RECEPCION' });

    expect(resultado.data.length).toBe(1);
    expect(resultado.data[0].id_conversacion).toBe(idCon);
  });

  it('con id de una conversacion inexistente devuelve data vacio', async () => {
    const resultado = await listarConversaciones({ id: 999999999 });
    expect(resultado.data).toEqual([]);
    expect(resultado.total).toBe(0);
  });
});
```

- [ ] **Step 9: Run tests to verify they fail**

Run: `npm test -- tests/atencion-cliente.listar.test.ts`
Expected: FAIL (`ultimo_mensaje` undefined, `conteos` undefined, `id` param ignored).

- [ ] **Step 10: Implement the changes in `listarConversaciones.js`**

After `findAndCountAll`, call `ultimosMensajesPorConversacion` with the page's ids and attach `ultimo_mensaje: mapa.get(fila.id_conversacion) ?? null` to each plain row. Call `contarConversacionesPorEstado()` unconditionally and attach as `conteos`. When `id` is present, build `where: { id_conversacion: id }` instead of the `estado` where clause, and skip `limit`/`offset` (or set `limit: 1, offset: 0`).

- [ ] **Step 11: Run tests to verify they pass**

Run: `npm test -- tests/atencion-cliente.listar.test.ts`
Expected: PASS

- [ ] **Step 12: Wire `id` through the route and verify with the existing API test file**

In `src/app/api/atencion-cliente/route.js`, read `searchParams.get('id')` and pass it to `listarConversaciones` alongside `estado`/`page`/`limit`.

Run: `npm test -- tests/atencion-cliente.api.test.ts`
Expected: PASS (unchanged behavior for the existing `?estado=` cases).

- [ ] **Step 13: Commit**

```bash
git add src/lib/db/ultimosMensajesPorConversacion.js src/lib/db/contarConversacionesPorEstado.js src/lib/db/listarConversaciones.js src/app/api/atencion-cliente/route.js tests/atencion-cliente.listar.test.ts
git commit -m "feat: agregar preview de ultimo mensaje, conteos y busqueda por id a listarConversaciones"
```

---

### Task 3: Webhook — capture Telegram contact name

**Files:**
- Modify: `src/app/api/telegram/webhook/route.js`
- Test: `tests/atencion-cliente.webhook.test.ts`

**Interfaces:**
- Consumes: `Conversacion` model from `@/lib/db/models`.
- Produces: `nombreDeContacto(chat: { first_name?: string; last_name?: string; username?: string }): string | null` (exported from the route module for direct unit testing); `obtenerOCrearConversacion(chatId, chat)` now takes a second argument and keeps `nombre_contacto` in sync on every message, before the aviso gate.

- [ ] **Step 1: Write the failing unit tests for `nombreDeContacto`**

```ts
import { nombreDeContacto } from '@/app/api/telegram/webhook/route';

describe('nombreDeContacto', () => {
  it('usa first_name + last_name cuando hay ambos', () => {
    expect(nombreDeContacto({ first_name: 'Maria', last_name: 'Fernandez' })).toBe('Maria Fernandez');
  });
  it('usa solo first_name si no hay last_name', () => {
    expect(nombreDeContacto({ first_name: 'Carlos' })).toBe('Carlos');
  });
  it('cae a @username si no hay first_name ni last_name', () => {
    expect(nombreDeContacto({ username: 'carlitos' })).toBe('@carlitos');
  });
  it('devuelve null si no hay nada', () => {
    expect(nombreDeContacto({})).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/atencion-cliente.webhook.test.ts`
Expected: FAIL (`nombreDeContacto` not exported / not defined).

- [ ] **Step 3: Implement `nombreDeContacto` and wire it into `obtenerOCrearConversacion`**

```js
export function nombreDeContacto(chat) {
  const nombre = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
  return nombre || (chat.username ? `@${chat.username}` : null);
}
```

Change `obtenerOCrearConversacion(chatId)` to `obtenerOCrearConversacion(chatId, chat)`. On create, pass `nombre_contacto: nombreDeContacto(chat)`. When an existing conversation is found, if `nombreDeContacto(chat)` is non-null and differs from the stored value, `await conversacion.update({ nombre_contacto: nombreContacto })`. Update the one call site in `manejarMensaje` to `obtenerOCrearConversacion(chatId, message.chat)` — this runs before the aviso-acceptance gate, satisfying the design decision that the name is captured from the first message even if the aviso isn't accepted yet.

- [ ] **Step 4: Write the failing integration test for the full webhook path**

```ts
it('el primer mensaje de un chat nuevo guarda nombre_contacto aunque el aviso no se haya aceptado', async () => {
  const chatId = nuevoChatId();
  chatIdsUsados.push(chatId);
  mockFetch();

  await POST(buildRequest({
    update_id: 1,
    message: { chat: { id: chatId, first_name: 'Maria', last_name: 'Fernandez' }, text: 'Hola' },
  }));

  const conversacion = await Conversacion.findOne({ where: { chat_id: chatId } });
  expect(conversacion!.get('nombre_contacto')).toBe('Maria Fernandez');
});

it('un mensaje posterior actualiza nombre_contacto si el nombre de Telegram cambio', async () => {
  const chatId = nuevoChatId();
  chatIdsUsados.push(chatId);
  const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
  await marcarAvisoAceptado(conversacion.get('id_conversacion') as number);
  mockFetch();

  await POST(buildRequest({
    update_id: 99,
    message: { chat: { id: chatId, first_name: 'Maria Actualizada' }, text: 'Hola otra vez' },
  }));

  const actualizada = await Conversacion.findOne({ where: { chat_id: chatId } });
  expect(actualizada!.get('nombre_contacto')).toBe('Maria Actualizada');
});
```

(`buildMensajeUpdate` currently only sends `{ chat: { id: chatId }, text }`; these two new tests build the request body directly with a richer `chat` object instead of using that helper.)

- [ ] **Step 5: Run full webhook test file to verify the new tests pass and nothing else broke**

Run: `npm test -- tests/atencion-cliente.webhook.test.ts`
Expected: PASS (all tests, including the pre-existing ones that use `buildMensajeUpdate` with a bare `{ id: chatId }` chat — `nombreDeContacto` must return `null` for those without throwing).

- [ ] **Step 6: Commit**

```bash
git add src/app/api/telegram/webhook/route.js tests/atencion-cliente.webhook.test.ts
git commit -m "feat: capturar nombre de contacto de Telegram en el webhook"
```

---

### Task 4: Pure helper — `tiempoRelativo`

**Files:**
- Create: `src/lib/tiempoRelativo.ts`
- Test: `tests/atencion-cliente.tiempo-relativo.test.ts`

**Interfaces:**
- Produces: `tiempoRelativo(fecha: string | Date, ahora?: Date): string` — used by both `BandejaConversaciones` (last-message time, pending wait time) and `PanelChat` (header).

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { tiempoRelativo } from '@/lib/tiempoRelativo';

describe('tiempoRelativo', () => {
  const ahora = new Date('2026-12-11T12:00:00Z');

  it('menos de 1 min: "ahora"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T11:59:40Z'), ahora)).toBe('ahora');
  });
  it('minutos: "hace 12 min"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T11:48:00Z'), ahora)).toBe('hace 12 min');
  });
  it('horas: "hace 3 h"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T09:00:00Z'), ahora)).toBe('hace 3 h');
  });
  it('dias: "hace 2 d"', () => {
    expect(tiempoRelativo(new Date('2026-12-09T12:00:00Z'), ahora)).toBe('hace 2 d');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/atencion-cliente.tiempo-relativo.test.ts`
Expected: FAIL (module doesn't exist).

- [ ] **Step 3: Implement `tiempoRelativo` in `src/lib/tiempoRelativo.ts`**

Diff in milliseconds between `ahora` (default `new Date()`) and `fecha`; under 60s → `'ahora'`; under 60min → `` `hace ${min} min` ``; under 24h → `` `hace ${h} h` ``; otherwise → `` `hace ${d} d` ``.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/atencion-cliente.tiempo-relativo.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/tiempoRelativo.ts tests/atencion-cliente.tiempo-relativo.test.ts
git commit -m "feat: agregar helper tiempoRelativo"
```

---

### Task 5: Pure helpers — `filtrarConversaciones` and `reconciliarEstadoPanel`

**Files:**
- Create: `src/app/dashboard/atencion-cliente/filtrarConversaciones.ts`
- Create: `src/app/dashboard/atencion-cliente/reconciliarEstadoPanel.ts`
- Create: `src/app/dashboard/atencion-cliente/tipos.ts`
- Test: `tests/atencion-cliente.filtrar-conversaciones.test.ts`
- Test: `tests/atencion-cliente.reconciliar-panel.test.ts`

**Interfaces:**
- Produces (in `tipos.ts`, shared by every frontend file in this task and the next three):
  ```ts
  export type PersonalAtiende = { id_personal: number; nombre: string; apellido: string };
  export type UltimoMensaje = { emisor: 'CLIENTE' | 'BOT' | 'PERSONAL'; contenido: string };
  export type FilaConversacion = {
    id_conversacion: number;
    canal: string;
    chat_id: string | number;
    estado: string;
    nombre_contacto: string | null;
    fecha_ultimo_mensaje: string | null;
    fecha_derivacion: string | null;
    personalAtiende: PersonalAtiende | null;
    ultimo_mensaje: UltimoMensaje | null;
  };
  export type Conteos = { PENDIENTE_RECEPCION: number; ATENDIDA_HUMANO: number; IA_ACTIVA: number };
  ```
- Produces: `filtrarConversaciones(filas: FilaConversacion[], texto: string): FilaConversacion[]` — case-insensitive match on `nombre_contacto` or `String(chat_id)`; empty/whitespace `texto` returns `filas` unchanged.
- Produces: `reconciliarEstadoPanel(anterior: FilaConversacion, fresca: FilaConversacion | null, idPersonalPropio: number): { fila: FilaConversacion; aviso: string | null }`.
- Consumes (next tasks): both functions, and the `FilaConversacion`/`Conteos` types, from this task.

- [ ] **Step 1: Write `tipos.ts`** (the block above, verbatim).

- [ ] **Step 2: Write the failing tests for `filtrarConversaciones`**

```ts
import { describe, it, expect } from 'vitest';
import { filtrarConversaciones } from '@/app/dashboard/atencion-cliente/filtrarConversaciones';
import type { FilaConversacion } from '@/app/dashboard/atencion-cliente/tipos';

const filas = [
  { id_conversacion: 1, nombre_contacto: 'Maria Fernandez', chat_id: 111 },
  { id_conversacion: 2, nombre_contacto: null, chat_id: 222 },
] as FilaConversacion[];

describe('filtrarConversaciones', () => {
  it('filtra por nombre_contacto, sin distinguir mayusculas', () => {
    expect(filtrarConversaciones(filas, 'maria').map((f) => f.id_conversacion)).toEqual([1]);
  });
  it('filtra por chat_id cuando no hay nombre', () => {
    expect(filtrarConversaciones(filas, '222').map((f) => f.id_conversacion)).toEqual([2]);
  });
  it('texto vacio devuelve todas sin cambios', () => {
    expect(filtrarConversaciones(filas, '')).toBe(filas);
  });
  it('sin coincidencias devuelve lista vacia', () => {
    expect(filtrarConversaciones(filas, 'nada-que-matchee')).toEqual([]);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail, then implement `filtrarConversaciones`**

Run: `npm test -- tests/atencion-cliente.filtrar-conversaciones.test.ts` → FAIL, then implement, then re-run → PASS.

- [ ] **Step 4: Write the failing tests for `reconciliarEstadoPanel`**

```ts
import { describe, it, expect } from 'vitest';
import { reconciliarEstadoPanel } from '@/app/dashboard/atencion-cliente/reconciliarEstadoPanel';
import type { FilaConversacion } from '@/app/dashboard/atencion-cliente/tipos';

function fila(overrides: Partial<FilaConversacion>): FilaConversacion {
  return {
    id_conversacion: 1, canal: 'TELEGRAM', chat_id: 1, estado: 'ATENDIDA_HUMANO',
    nombre_contacto: 'Maria', fecha_ultimo_mensaje: null, fecha_derivacion: null,
    personalAtiende: { id_personal: 9, nombre: 'Ana', apellido: 'Lopez' }, ultimo_mensaje: null,
    ...overrides,
  };
}

describe('reconciliarEstadoPanel', () => {
  it('sin cambios: aviso null, fila actualizada a la fresca', () => {
    const anterior = fila({});
    const fresca = fila({ ultimo_mensaje: { emisor: 'CLIENTE', contenido: 'hola' } });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBeNull();
    expect(r.fila).toEqual(fresca);
  });

  it('otro miembro del personal la tomo: aviso con su nombre', () => {
    const anterior = fila({ estado: 'PENDIENTE_RECEPCION', personalAtiende: null });
    const fresca = fila({ estado: 'ATENDIDA_HUMANO', personalAtiende: { id_personal: 5, nombre: 'Carlos', apellido: 'Rojas' } });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación ahora la atiende Carlos Rojas.');
  });

  it('se cerro: aviso de cerrada', () => {
    const anterior = fila({});
    const fresca = fila({ estado: 'CERRADA' });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación fue cerrada.');
  });

  it('volvio a la IA: aviso correspondiente', () => {
    const anterior = fila({});
    const fresca = fila({ estado: 'IA_ACTIVA', personalAtiende: null });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación volvió a la IA.');
  });

  it('ya no existe (fresca null): mantiene la fila anterior y avisa que no esta disponible', () => {
    const anterior = fila({});
    const r = reconciliarEstadoPanel(anterior, null, 9);
    expect(r.aviso).toBe('Esta conversación ya no está disponible.');
    expect(r.fila).toEqual(anterior);
  });
});
```

- [ ] **Step 5: Run tests to verify they fail**

Run: `npm test -- tests/atencion-cliente.reconciliar-panel.test.ts`
Expected: FAIL (module doesn't exist).

- [ ] **Step 6: Implement `reconciliarEstadoPanel` in `src/app/dashboard/atencion-cliente/reconciliarEstadoPanel.ts`**

Compare `fresca` to `anterior` per the five cases in the tests above, in this order: `fresca === null` → keep `anterior`, aviso de no disponible; `fresca.estado === 'CERRADA'` → aviso de cerrada; `fresca.estado === 'ATENDIDA_HUMANO' && fresca.personalAtiende?.id_personal !== idPersonalPropio` → aviso con nombre y apellido de `fresca.personalAtiende`; `fresca.estado === 'IA_ACTIVA'` → aviso de vuelta a IA; otherwise → `aviso: null, fila: fresca`.

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm test -- tests/atencion-cliente.reconciliar-panel.test.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add src/app/dashboard/atencion-cliente/tipos.ts src/app/dashboard/atencion-cliente/filtrarConversaciones.ts src/app/dashboard/atencion-cliente/reconciliarEstadoPanel.ts tests/atencion-cliente.filtrar-conversaciones.test.ts tests/atencion-cliente.reconciliar-panel.test.ts
git commit -m "feat: agregar helpers puros de filtrado y reconciliacion de la bandeja"
```

---

### Task 6: `BandejaConversaciones` component (list column)

**Files:**
- Create: `src/app/dashboard/atencion-cliente/BandejaConversaciones.tsx`
- Modify: `src/components/ui/icons.tsx`

**Interfaces:**
- Consumes: `FilaConversacion`, `Conteos` from `./tipos`; `filtrarConversaciones` from `./filtrarConversaciones`; `tiempoRelativo` from `@/lib/tiempoRelativo`.
- Produces:
  ```ts
  export type Pestana = 'PENDIENTE_RECEPCION' | 'ATENDIDA_HUMANO' | 'IA_ACTIVA' | 'CERRADA' | '';

  export default function BandejaConversaciones(props: {
    filas: FilaConversacion[];
    conteos: Conteos;
    pestanaActiva: Pestana;
    onCambiarPestana: (p: Pestana) => void;
    idSeleccionado: number | null;
    onSeleccionar: (fila: FilaConversacion) => void;
    cargando: boolean;
  }): JSX.Element
  ```
  Consumed by `AtencionClientePageClient` (Task 8).

- [ ] **Step 1: Add the new icons to `src/components/ui/icons.tsx`**

`IconSearch` and `IconClock`, same style as the existing icons (`width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"`).

- [ ] **Step 2: Implement `BandejaConversaciones.tsx`**

- Local `texto` search state; renders `filtrarConversaciones(filas, texto)`.
- Tabs row: the five options from Global Constraints, each a button calling `onCambiarPestana`; `PENDIENTE_RECEPCION`/`ATENDIDA_HUMANO`/`IA_ACTIVA` show their count from `conteos` next to the label (`Cerradas`/`Todas` show no count, per the design doc). Active tab styled like the current sidebar's active item (`border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]`, matching `DashboardShell.tsx`).
- Search input using the existing `SearchBar` component (`src/components/ui/SearchBar.tsx`).
- List: one row per `FilaConversacion` — small color dot per estado (table from Global Constraints), `nombre_contacto ?? chat_id`, `tiempoRelativo(fecha_ultimo_mensaje)`, one-line preview (`${ETIQUETA_EMISOR[ultimo_mensaje.emisor]}: ${contenido}` truncated to 80 chars, or "Sin mensajes todavía" when `ultimo_mensaje` is `null`), wait time (`tiempoRelativo(fecha_derivacion)`) when `estado === 'PENDIENTE_RECEPCION'`, assignee short name when `estado === 'ATENDIDA_HUMANO'`. Selected row gets `bg-[var(--accent-bg)]` + left border, same pattern as the sidebar's active link.
- Empty states: `cargando` → a loading line; no rows after filtering → "No hay conversaciones en este estado." (filtered-to-empty) distinct from the loading state (Review Focus: search-with-no-match must not look like "still loading").

- [ ] **Step 3: Manual verification**

Not unit-testable (no component test infra in this repo, consistent with the rest of the dashboard). Deferred to Task 8's end-to-end manual verification in the browser, where this component is first rendered with real data.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/icons.tsx src/app/dashboard/atencion-cliente/BandejaConversaciones.tsx
git commit -m "feat: agregar componente BandejaConversaciones"
```

---

### Task 7: `PanelChat` component (chat column)

**Files:**
- Create: `src/app/dashboard/atencion-cliente/PanelChat.tsx`

**Interfaces:**
- Consumes: `FilaConversacion` from `./tipos`; `tiempoRelativo` from `@/lib/tiempoRelativo`; existing `Button` from `@/components/ui/Button`.
- Produces:
  ```ts
  export type FilaMensaje = {
    id_mensaje: number;
    emisor: 'CLIENTE' | 'BOT' | 'PERSONAL';
    contenido: string;
    fecha_hora: string;
    entregado: boolean;
  };

  export default function PanelChat(props: {
    conversacion: FilaConversacion | null;
    mensajes: FilaMensaje[];
    cargandoMensajes: boolean;
    aviso: string | null;
    esMia: boolean;
    textoMensaje: string;
    onCambiarTexto: (v: string) => void;
    onEnviar: () => void;
    enviando: boolean;
    onTomar: () => void;
    onDevolverIA: () => void;
    onCerrar: () => void;
  }): JSX.Element
  ```
  Consumed by `AtencionClientePageClient` (Task 8). `FilaMensaje` replaces the type of the same name currently defined inline in `AtencionClientePageClient.tsx`.

- [ ] **Step 1: Add `IconSend`, `IconReturn`, `IconX` to `src/components/ui/icons.tsx`**

Same stroke style as the rest of `icons.tsx`.

- [ ] **Step 2: Implement `PanelChat.tsx`**

- `conversacion === null` → centered empty state: "Selecciona una conversación para ver los mensajes."
- Header: `nombre_contacto ?? chat_id`, small `canal` + `chat_id` line, estado chip (same color mapping as the list), `Atiende: {nombre} {apellido}` when `personalAtiende` is set.
- `aviso` (from `reconciliarEstadoPanel`), when non-null, renders as a dismissible-looking but always-visible banner directly under the header, in `--warning-bg`/`--warning` text.
- Historial: reuse the current message rendering from `AtencionClientePageClient.tsx` (cliente left-aligned, IA/personal right-aligned with `ETIQUETA_EMISOR`, timestamp, "no entregado" badge), moved here as-is logically, just restyled to fill the panel height with its own scroll instead of the modal's `max-h-96`.
- Input row: text input + `Enviar` button (`IconSend`), `onKeyDown` Enter → `onEnviar`, both disabled when `enviando` is true, when `conversacion` is null, **or when `aviso` is non-null** (Review Focus: can't send into a conversation reconciliation says is no longer yours).
- Acciones row: `Tomar conversación` when `conversacion.estado === 'PENDIENTE_RECEPCION'`; `Devolver a la IA` + `Cerrar conversación` when `esMia && conversacion.estado === 'ATENDIDA_HUMANO'` and `aviso` is null; otherwise no action buttons.

- [ ] **Step 3: Manual verification**

Deferred to Task 8, same reasoning as Task 6.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/icons.tsx src/app/dashboard/atencion-cliente/PanelChat.tsx
git commit -m "feat: agregar componente PanelChat"
```

---

### Task 8: Rewrite `AtencionClientePageClient` as the inbox orchestrator

**Files:**
- Modify: `src/app/dashboard/atencion-cliente/AtencionClientePageClient.tsx`

**Interfaces:**
- Consumes: `BandejaConversaciones`/`Pestana` (Task 6), `PanelChat`/`FilaMensaje` (Task 7), `FilaConversacion`/`Conteos` (Task 5), `reconciliarEstadoPanel` (Task 5), `usePersonal` from `@/app/dashboard/DashboardShell`, `useToast` from `@/components/ui/Toast`, `api` from `@/utils/api`.
- Produces: the default export rendered by `src/app/dashboard/atencion-cliente/page.tsx` (unchanged import, so no other file needs to change).

- [ ] **Step 1: Replace state and data-fetching**

Keep `estado` renamed conceptually to `pestana: Pestana` (default `'PENDIENTE_RECEPCION'`), `filas: FilaConversacion[]`, `total`, `cargando`. Add `conteos: Conteos` (default all-zero object) from the list response. Replace `conversacionAbierta: FilaConversacion | null` state's *role*: track `idSeleccionado: number | null` plus the current `filaSeleccionada: FilaConversacion | null` kept in sync by reconciliation (per Task 5), not by holding a snapshot that goes stale.

To avoid Review Focus's tab-race condition: give `cargarLista` a request-sequence guard — an incrementing `useRef` counter captured at call time, compared on resolution; a response is applied only if it's still the latest request issued. Apply this both to the tab-filtered list fetch and to drop the previous ad-hoc "mostrarCargando" boolean-only guard.

- [ ] **Step 2: Add the reconciliation poll for the open conversation**

Alongside the existing 15s list refetch, when `idSeleccionado !== null`, also call `api.get('/atencion-cliente', { params: { id: idSeleccionado } })` on the same interval tick. Feed its single row (or `null` if `data` is empty) and the current `filaSeleccionada` into `reconciliarEstadoPanel(filaSeleccionada, fresca, id_personal)` (from `usePersonal()`), store the result's `fila` back into `filaSeleccionada` and its `aviso` into a new `aviso: string | null` state passed to `PanelChat`.

- [ ] **Step 3: Add message polling for the open panel**

Keep the existing `cargarMensajes(idConversacion)` function, but also call it on the same 15s tick when a conversation is open (in addition to the initial load on selection). Preserve scroll position: before updating `mensajes`, read whether the message list container is scrolled to within a small threshold of its bottom; after updating, if it was at the bottom, scroll it back to the bottom, otherwise leave the scroll position untouched (Review Focus is about not disrupting someone reading older messages — do this with a `ref` to the scrollable container, no new library).

- [ ] **Step 4: Wire actions to the new components**

`tomar`, `enviarMensaje`, `devolverAIA`, `cerrarConversacion` keep their existing bodies (same endpoints, same success/error toasts), just retarget their success paths: no more `cerrarModal()` (no modal), instead clear `aviso`/update `filaSeleccionada` from the response where available, and trigger an immediate `cargarLista` refresh (as today).

- [ ] **Step 5: Replace the render method**

Two-column layout (`flex` row, left ~35% min `~280px`, right ~65%), both columns at a fixed viewport-relative height so the page doesn't scroll as a whole (e.g. `h-[calc(100vh-4rem)]` adjusted to the dashboard's existing `p-8` on `<main>` — confirm the exact value against `DashboardShell.tsx`'s current padding while implementing, so neither column clips under the header). Left: `<BandejaConversaciones>` with the props from Task 6's interface. Right: `<PanelChat>` with the props from Task 7's interface (`conversacion={filaSeleccionada}`, `esMia={filaSeleccionada?.personalAtiende?.id_personal === id_personal}`). Remove the `DataTable`, `Pagination`, `Modal`, `FormField`/`inputClass` `<select>`, and `RowActionButton` usages entirely from this file (they stay as shared components for other screens, just unused here).

- [ ] **Step 6: Manual verification in the browser**

Start the dev server (`npm run dev`) and, logged in as a `RECEPCION`/`ADMIN` user, exercise: switching tabs and seeing the counts match; opening a `PENDIENTE_RECEPCION` conversation and taking it; sending a message and seeing it appear without closing anything; searching by name and by chat id, including a search with no match; opening a conversation, then (from a second browser/session logged in as another staff member) taking or closing it, and confirming the first panel shows the reconciliation banner and disables input instead of breaking; switching tabs rapidly while a fetch is in flight and confirming the list doesn't flash stale rows. Confirm visually that no estado color appears as a full-row/full-card background (Anti-objetivo from the spec), only as the small dot/chip.

- [ ] **Step 7: Commit**

```bash
git add src/app/dashboard/atencion-cliente/AtencionClientePageClient.tsx
git commit -m "feat: rediseñar Atencion al cliente como bandeja de conversaciones"
```
