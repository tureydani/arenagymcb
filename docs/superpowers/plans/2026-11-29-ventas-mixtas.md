# Ventas Mixtas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar que una venta de productos se cobre en varias líneas de `canal_cobro` (ej. 100 Bs efectivo + 50 Bs tarjeta), igual que ya funciona para pagos de membresía, sin tocar ninguna vista ni trigger del esquema.

**Architecture:** Columna nueva `ventas.id_grupo_venta` (UUID, nullable). Una venta mixta se guarda como varias filas de `ventas` que comparten ese grupo — una por canal, cada una con su propio `canal_cobro` y su porción del total. Solo la primera fila del grupo carga los `detalle_ventas` (productos reales) y descuenta stock; las demás son filas "de cobro" puras. `v_jornada_resumen` sigue sumando por canal sin cambios porque cada fila sigue teniendo un solo canal real. `listarVentasAgrupadas` (SQL con CTE, mismo patrón que `listarPagosAgrupados`) agrupa el listado y trae directo los productos y el total correcto de la fila primaria, para que "Ver detalle" no necesite una llamada aparte.

**Tech Stack:** Next.js Route Handlers, Sequelize (`sequelize.query` para el CTE de agrupamiento, `sequelize.transaction` + `lock: t.LOCK.UPDATE` para escrituras), Postgres, React/TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-ventas-mixtas-design.md`

## Global Constraints

- Ninguna vista (`v_jornada_resumen`, `v_resultado_mensual`) ni trigger de `arena_gym_schema.sql` se modifica; solo se agrega la columna `ventas.id_grupo_venta` y se corrige el comentario de `ventas.total` en el mismo commit de la migración.
- Exactamente una fila del grupo (`lineas[0]`, la primera creada) carga `detalle_ventas` y descuenta stock; las demás filas del grupo nunca tienen `detalle_ventas` ni tocan stock por sí mismas.
- El total de cada fila del grupo es el monto de esa línea de cobro, no el total de productos; el total real de la venta es `SUM(total)` de todas las filas del grupo.
- Validación servidor, atómica (cero filas creadas si algo falla, incluido el stock ya "descontado" dentro de la transacción no confirmada): `lineas.length >= 2`, cada línea con `canal_cobro` ∈ `CANALES_COBRO` y `monto > 0`, y `SUM(lineas[].monto)` debe igualar el total calculado de los productos (comparado en centavos, no floats).
- Una venta sin `lineas` (el body de hoy) se comporta exactamente igual que hoy — mismo código de camino legado, mismo response shape.
- Anulación: bloquear (`SELECT ... FOR UPDATE`) todas las filas del grupo, revalidar `anulado` después del lock, actualizar todas en una transacción; el stock se repone leyendo `detalle_ventas` de **todos los ids del grupo** (solo la fila primaria tendrá filas ahí, así que se repone una sola vez de forma natural, sin tener que saber cuál es "la primaria").
- RBAC de `ventas` no cambia: `ver`/`crear` → ADMIN+RECEPCION, `anular` → ADMIN (mismos `exigirPermiso` existentes).
- `GET /api/ventas` agrupa en SQL por `COALESCE(id_grupo_venta::text, id_venta::text)`; `listarPaginado.js` no se toca.

## Review Focus

- Una venta mixta con 1 sola línea, o con una línea de `monto <= 0` / `canal_cobro` inválido, debe rechazarse con 400 y no crear ninguna fila ni descontar stock — Task 3.
- La suma de las líneas que no coincide con el total real de los productos debe rechazarse con 400, sin dejar stock descontado (la transacción se revierte entera) — Task 3.
- Anular cualquier línea del grupo repone el stock **una sola vez**, no una vez por fila del grupo — Task 4.
- Dos anulaciones concurrentes sobre el mismo grupo: una 200, la otra 404, nunca las dos 200 — Task 4.
- Un boundary de paginación no debe partir una venta mixta en dos páginas del listado agrupado — Task 2.
- El timeline de "Caja actual" sigue filtrando por canal correctamente para una venta mixta (cada fila del grupo tiene su propio canal real) — Task 5.

---

## Task 1: Columna `id_grupo_venta` + modelo

**Files:**
- Create: `scripts/migrations/2026-11-29-ventas-id-grupo-venta.sql`
- Modify: `src/lib/db/models/venta.js`
- Modify: `arena_gym_schema.sql` (columna + comentario de `total`, sección `CREATE TABLE ventas`)
- Test: `tests/migrations/ventas-grupo.test.ts`

**Interfaces:**
- Produces: `Venta.id_grupo_venta` (UUID string | null), disponible para todas las tareas siguientes vía el modelo Sequelize `Venta`.

- [ ] **Step 1: Escribir la migración**

```sql
-- ventas.id_grupo_venta: agrupa varias filas de `ventas` que comparten una
-- misma venta mixta (varios canal_cobro para un solo cobro). Mismo rol que
-- pagos.id_grupo_pago. Ver docs/superpowers/specs/2026-11-29-ventas-mixtas-design.md.
ALTER TABLE ventas ADD COLUMN id_grupo_venta UUID;
```

- [ ] **Step 2: Correr la migración contra la DB de dev**

Run: `node --env-file=.env.local -e "require('./src/lib/db/sequelize.js').default.query(require('fs').readFileSync('scripts/migrations/2026-11-29-ventas-id-grupo-venta.sql','utf8')).then(()=>process.exit(0))"`
Expected: sin error.

- [ ] **Step 3: Actualizar `arena_gym_schema.sql`**

En el bloque `CREATE TABLE ventas` (línea ~209-222), agregar `id_grupo_venta UUID,` después de `id_cliente` y antes de `canal_cobro` (mismo lugar relativo que `pagos.id_grupo_pago` ocupa respecto a `id_registro`/`monto`). Corregir el comentario de `total` de `-- = SUM(detalle_ventas.subtotal), lo calcula la API` a `-- = SUM(detalle_ventas.subtotal) para una venta sin grupo o para la fila primaria de un id_grupo_venta; en las demás filas del grupo es el monto de esa línea de cobro, lo calcula la API`.

- [ ] **Step 4: Agregar el campo al modelo**

En `src/lib/db/models/venta.js`, agregar `id_grupo_venta: DataTypes.UUID,` al `Venta.init`, en el mismo lugar relativo que ocupa en el esquema (después de `id_cliente`).

- [ ] **Step 5: Escribir el test**

```ts
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'crypto';
import { Venta } from '@/lib/db/models';

describe('Venta model: id_grupo_venta', () => {
  it('acepta y devuelve id_grupo_venta', async () => {
    const grupo = randomUUID();
    const venta = await Venta.create({
      id_jornada: 1, canal_cobro: 'EFECTIVO', total: 10, id_personal: 2,
      id_grupo_venta: grupo, anulado: false,
    });
    const leida = await Venta.findByPk(venta.get('id_venta'));
    expect(leida!.get('id_grupo_venta')).toBe(grupo);
    await venta.destroy();
  });
});
```

- [ ] **Step 6: Correr el test**

Run: `npx vitest run tests/migrations/ventas-grupo.test.ts`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add scripts/migrations/2026-11-29-ventas-id-grupo-venta.sql src/lib/db/models/venta.js arena_gym_schema.sql tests/migrations/ventas-grupo.test.ts
git commit -m "feat: add id_grupo_venta column for mixed-payment sales"
```

---

## Task 2: Listado agrupado (helper + GET)

**Files:**
- Create: `src/lib/db/listarVentasAgrupadas.js`
- Create: `tests/helpers/producto.ts`
- Create: `tests/helpers/venta.ts`
- Modify: `src/app/api/ventas/route.js:1-42` (GET + imports; POST intacto en esta tarea)
- Test: `tests/listarVentasAgrupadas.test.ts`

**Interfaces:**
- Produces: `listarVentasAgrupadas({ page, limit, q, idJornada }) => Promise<{ data: VentaAgrupada[], total, page, limit }>` donde
  `VentaAgrupada = { grupo_key: string, id_grupo_venta: string | null, fecha_venta: string, monto_total: string, anulado: boolean, cliente: { nombre, apellido, telefono } | null, lineas: { id_venta: number, canal_cobro: string, monto: string, anulado: boolean }[], productos: { id_detalle: number, cantidad: number, precio_unitario: string, es_mayoreo: boolean, subtotal: string, producto: { nombre: string } }[] }`.
- Produces: `crearProductoDePrueba({ precio, stock, precioMayoreo?, cantidadMayoreo? }) => Promise<{ id_producto: number }>` y `limpiarProductosDePrueba() => Promise<void>` en `tests/helpers/producto.ts`.
- Produces: `registrarIdsVentaDePrueba(ids: number[]) => void` y `limpiarVentasDePrueba() => Promise<void>` en `tests/helpers/venta.ts` — borran `detalle_ventas` y luego `ventas` de los ids registrados. Se llama `limpiarVentasDePrueba()` **antes** de `limpiarProductosDePrueba()` en el `afterAll` de cada archivo de test (las ventas de prueba referencian los productos de prueba por FK).

- [ ] **Step 1: Escribir `tests/helpers/producto.ts`**

```ts
import { Producto } from '@/lib/db/models';

let contador = 0;
const idsCreados: number[] = [];

export async function crearProductoDePrueba(
  opts: { precio: number; stock: number; precioMayoreo?: number; cantidadMayoreo?: number }
): Promise<{ id_producto: number }> {
  contador += 1;
  const producto = await Producto.create({
    nombre: `Producto de prueba ${Date.now()}-${contador}`,
    precio: opts.precio,
    stock: opts.stock,
    precio_mayoreo: opts.precioMayoreo ?? null,
    cantidad_mayoreo: opts.cantidadMayoreo ?? null,
    activo: true,
  });
  idsCreados.push(producto.get('id_producto') as number);
  return { id_producto: producto.get('id_producto') as number };
}

export async function limpiarProductosDePrueba(): Promise<void> {
  if (idsCreados.length === 0) return;
  await Producto.destroy({ where: { id_producto: idsCreados } });
  idsCreados.length = 0;
}
```

- [ ] **Step 2: Escribir `tests/helpers/venta.ts`**

```ts
import { Venta, DetalleVenta } from '@/lib/db/models';

const idsCreados: number[] = [];

export function registrarIdsVentaDePrueba(ids: number[]): void {
  idsCreados.push(...ids);
}

export async function limpiarVentasDePrueba(): Promise<void> {
  if (idsCreados.length === 0) return;
  await DetalleVenta.destroy({ where: { id_venta: idsCreados } });
  await Venta.destroy({ where: { id_venta: idsCreados } });
  idsCreados.length = 0;
}
```

- [ ] **Step 3: Escribir los tests que fallan**

```ts
// tests/listarVentasAgrupadas.test.ts
import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { listarVentasAgrupadas } from '@/lib/db/listarVentasAgrupadas';
import { Venta, DetalleVenta } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearProductoDePrueba, limpiarProductosDePrueba } from './helpers/producto';
import { registrarIdsVentaDePrueba, limpiarVentasDePrueba } from './helpers/venta';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as ventasGET } from '@/app/api/ventas/route';

const ID_ADMIN = 2;

afterAll(async () => {
  await limpiarVentasDePrueba();
  await limpiarProductosDePrueba();
});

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

describe('listarVentasAgrupadas', () => {
  it('agrupa filas que comparten id_grupo_venta en una sola fila lógica, con los productos de la fila primaria', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 50 });
      const grupo = randomUUID();
      const primaria = await Venta.create({ id_jornada, id_grupo_venta: grupo, canal_cobro: 'EFECTIVO', total: 30, id_personal: ID_ADMIN, anulado: false });
      const secundaria = await Venta.create({ id_jornada, id_grupo_venta: grupo, canal_cobro: 'QR', total: 10, id_personal: ID_ADMIN, anulado: false });
      await DetalleVenta.create({ id_venta: primaria.get('id_venta'), id_producto, cantidad: 2, precio_unitario: 20, es_mayoreo: false });
      const suelta = await Venta.create({ id_jornada, canal_cobro: 'TARJETA', total: 5, id_personal: ID_ADMIN, anulado: false });
      registrarIdsVentaDePrueba([primaria.get('id_venta'), secundaria.get('id_venta'), suelta.get('id_venta')] as number[]);

      const { data, total } = await listarVentasAgrupadas({ idJornada: id_jornada });

      expect(total).toBe(2);
      const mixta = data.find((v) => v.lineas.length === 2)!;
      expect(Number(mixta.monto_total)).toBe(40);
      expect(mixta.id_grupo_venta).toBe(grupo);
      expect(mixta.productos).toHaveLength(1);
      expect(mixta.productos[0].cantidad).toBe(2);
      const simple = data.find((v) => v.lineas.length === 1)!;
      expect(Number(simple.monto_total)).toBe(5);
      expect(simple.id_grupo_venta).toBeNull();
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('pagina por grupo lógico, no por fila física', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const idsCreadas: number[] = [];
      for (let i = 0; i < 3; i++) {
        const grupo = randomUUID();
        const a = await Venta.create({ id_jornada, id_grupo_venta: grupo, canal_cobro: 'EFECTIVO', total: 10, id_personal: ID_ADMIN, anulado: false });
        const b = await Venta.create({ id_jornada, id_grupo_venta: grupo, canal_cobro: 'QR', total: 10, id_personal: ID_ADMIN, anulado: false });
        idsCreadas.push(a.get('id_venta') as number, b.get('id_venta') as number);
      }
      registrarIdsVentaDePrueba(idsCreadas);

      const { data, total } = await listarVentasAgrupadas({ idJornada: id_jornada, page: 1, limit: 2 });

      expect(total).toBe(3);
      expect(data).toHaveLength(2);
      expect(data.every((v) => v.lineas.length === 2)).toBe(true);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});

describe('GET /api/ventas (route)', () => {
  it('403 para un rol sin ventas.ver (ENTRENADOR)', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ADMIN);
    const res = await ventasGET(new Request('http://localhost/api/ventas', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(403);
  });

  it('200 con la forma agrupada para RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], ID_ADMIN);
    const res = await ventasGET(new Request('http://localhost/api/ventas', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
});
```

- [ ] **Step 4: Correr los tests para verificar que fallan**

Run: `npx vitest run tests/listarVentasAgrupadas.test.ts`
Expected: FAIL — `Cannot find module '@/lib/db/listarVentasAgrupadas'`.

- [ ] **Step 5: Implementar `listarVentasAgrupadas` en `src/lib/db/listarVentasAgrupadas.js`**

Mismo patrón que `src/lib/db/listarPagosAgrupados.js` (CTE con `filtrado` + `grupos`, luego dos queries contra el mismo `BASE_CTE`: filas paginadas y `count(*)`). La fila primaria del grupo es `MIN(id_venta)` (la primera creada, por el autoincrement); los productos se traen con una subquery correlacionada contra esa fila.

```js
import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

const BASE_CTE = `
  WITH filtrado AS (
    SELECT v.id_venta, v.id_grupo_venta, v.total, v.canal_cobro, v.fecha_venta, v.anulado, v.id_cliente,
           c.nombre AS cliente_nombre, c.apellido AS cliente_apellido, c.telefono AS cliente_telefono
      FROM ventas v
      LEFT JOIN clientes c ON c.id_cliente = v.id_cliente
     WHERE (:idJornada::int IS NULL OR v.id_jornada = :idJornada)
       AND (:q::text IS NULL OR c.nombre ILIKE :qLike OR c.apellido ILIKE :qLike OR c.telefono ILIKE :qLike)
  ),
  grupos AS (
    SELECT COALESCE(id_grupo_venta::text, id_venta::text) AS grupo_key,
           MIN(id_grupo_venta::text) AS id_grupo_venta,
           MIN(fecha_venta) AS fecha_venta,
           SUM(total) AS monto_total,
           bool_and(anulado) AS anulado,
           MIN(id_venta) AS id_venta_primaria,
           MAX(id_cliente) AS id_cliente,
           MAX(cliente_nombre) AS cliente_nombre,
           MAX(cliente_apellido) AS cliente_apellido,
           MAX(cliente_telefono) AS cliente_telefono,
           json_agg(json_build_object(
             'id_venta', id_venta, 'canal_cobro', canal_cobro, 'monto', total, 'anulado', anulado
           ) ORDER BY id_venta) AS lineas
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarVentasAgrupadas({ page, limit, q, idJornada } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  const replacements = {
    idJornada: idJornada ? Number(idJornada) : null,
    q: q || null,
    qLike: q ? `%${q}%` : null,
    limit: tamano,
    offset: (pagina - 1) * tamano,
  };

  const filas = await sequelize.query(
    `${BASE_CTE}
     SELECT g.*,
       (SELECT json_agg(json_build_object(
          'id_detalle', d.id_detalle, 'cantidad', d.cantidad, 'precio_unitario', d.precio_unitario,
          'es_mayoreo', d.es_mayoreo, 'subtotal', d.subtotal, 'producto', json_build_object('nombre', p.nombre)
        ) ORDER BY d.id_detalle)
          FROM detalle_ventas d JOIN productos p ON p.id_producto = d.id_producto
         WHERE d.id_venta = g.id_venta_primaria) AS productos
     FROM grupos g
     ORDER BY g.fecha_venta DESC, g.grupo_key
     LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );

  const [{ total }] = await sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM grupos`, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    data: filas.map((f) => ({
      grupo_key: f.grupo_key,
      id_grupo_venta: f.id_grupo_venta,
      fecha_venta: f.fecha_venta,
      monto_total: f.monto_total,
      anulado: f.anulado,
      cliente: f.id_cliente ? { nombre: f.cliente_nombre, apellido: f.cliente_apellido, telefono: f.cliente_telefono } : null,
      lineas: f.lineas,
      productos: f.productos ?? [],
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
```

- [ ] **Step 6: Wire `GET /api/ventas`**

En `src/app/api/ventas/route.js`: reemplazar la llamada a `listarPaginado(Venta, {...})` por `listarVentasAgrupadas({ page: searchParams.get('page'), limit: searchParams.get('limit'), q, idJornada })`. Quitar los imports que quedan sin uso en el archivo tras el cambio (`Op`, `listarPaginado`, `Cliente` — `POST` no los necesita). Mantener el `exigirPermiso(payload, 'ventas', 'ver')` donde está.

- [ ] **Step 7: Correr los tests para verificar que pasan**

Run: `npx vitest run tests/listarVentasAgrupadas.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 8: Commit**

```bash
git add src/lib/db/listarVentasAgrupadas.js src/app/api/ventas/route.js tests/listarVentasAgrupadas.test.ts tests/helpers/producto.ts tests/helpers/venta.ts
git commit -m "feat: group ventas by id_grupo_venta in the listing, paginated in SQL"
```

---

## Task 3: Creación mixta (`POST /api/ventas`)

**Files:**
- Modify: `src/app/api/ventas/route.js` (handler `POST`)
- Test: `tests/ventas.test.ts` (nuevo)

**Interfaces:**
- Consumes: `CANALES_COBRO`, `crearProductoDePrueba`/`limpiarProductosDePrueba` (Task 2), `registrarIdsVentaDePrueba`/`limpiarVentasDePrueba` (Task 2).
- Produces: `POST /api/ventas` — body legado `{ id_cliente?, canal_cobro, items }` sigue devolviendo `201` con una sola `Venta`, sin cambios. Body nuevo `{ id_cliente?, items, lineas: [{canal_cobro, monto}, ...] }` (≥2 líneas, suma == total calculado de `items`) devuelve `201` con `{ id_grupo_venta: string, ventas: Venta[] }`.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// tests/ventas.test.ts
import { describe, it, expect, afterAll } from 'vitest';
import { Venta, Producto } from '@/lib/db/models';
import { POST as ventasPOST } from '@/app/api/ventas/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearProductoDePrueba, limpiarProductosDePrueba } from './helpers/producto';
import { registrarIdsVentaDePrueba, limpiarVentasDePrueba } from './helpers/venta';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

afterAll(async () => {
  await limpiarVentasDePrueba();
  await limpiarProductosDePrueba();
});

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ efectivo_contado: 999999 }) }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('POST /api/ventas — venta mixta', () => {
  it('crea N filas compartiendo un id_grupo_venta cuando la suma de líneas coincide con el total de productos', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 3 }], // total = 60
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 40 }, { canal_cobro: 'QR', monto: 20 }],
      }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.ventas).toHaveLength(2);
      expect(body.id_grupo_venta).toBeTruthy();
      registrarIdsVentaDePrueba(body.ventas.map((v: { id_venta: number }) => v.id_venta));
      expect(body.ventas.every((v: { id_grupo_venta: string }) => v.id_grupo_venta === body.id_grupo_venta)).toBe(true);

      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(7);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rechaza con 400 y no descuenta stock si la suma de líneas no coincide con el total de productos', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 3 }], // total real = 60
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 40 }, { canal_cobro: 'QR', monto: 10 }], // suma 50
      }));
      expect(res.status).toBe(400);
      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rechaza una venta mixta con menos de 2 líneas, sin tocar stock', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 1 }],
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 20 }],
      }));
      expect(res.status).toBe(400);
      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('mantiene el camino legado (sin lineas) funcionando igual que hoy', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 15, stock: 5 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 1 }], canal_cobro: 'TARJETA',
      }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id_grupo_venta).toBeFalsy();
      expect(Number(body.total)).toBe(15);
      registrarIdsVentaDePrueba([body.id_venta]);
    } finally { await cerrarJornada(id_jornada, token); }
  });
});
```

- [ ] **Step 2: Correr los tests para verificar que fallan**

Run: `npx vitest run tests/ventas.test.ts`
Expected: FAIL (el handler ignora `lineas` hoy).

- [ ] **Step 3: Implementar la rama mixta en `POST` de `src/app/api/ventas/route.js`**

Agregar `import { randomUUID } from 'crypto';`. Destructurar `const { id_cliente, canal_cobro, items, lineas } = body;`. Antes de tocar la DB: si `lineas !== undefined`, validar `Array.isArray(lineas) && lineas.length >= 2` (400 `'Una venta mixta necesita al menos 2 líneas'` si no) y cada línea con una función local `validarLineaVenta(linea)` (mismas reglas que `validarLinea` de `pagos/route.js`: `monto > 0` y `canal_cobro` ∈ `CANALES_COBRO`, 400 en el primer error). Si `lineas === undefined`, mantener exactamente la validación de `canal_cobro` que ya existe hoy. La validación de `items` (al menos uno, cada uno con producto y cantidad > 0) se mantiene igual para ambos caminos.

Dentro de la transacción existente (el `for (const item of items)` que bloquea producto, valida stock, calcula `total` y arma `detallesAInsertar` se mantiene sin cambios): después de calcular `total`, si `lineas !== undefined`, comparar en centavos `Math.round(lineas.reduce((acc, l) => acc + Number(l.monto), 0) * 100) !== Math.round(total * 100)` y, si no coincide, `throw new ErrorValidacionLineas('La suma de las líneas no coincide con el total de los productos')` (clase nueva, local al archivo, igual que `ErrorNegocio`). Si coincide (o si es el camino legado), crear la(s) fila(s):

- Legado (`lineas === undefined`): exactamente el `Venta.create` + `DetalleVenta.bulkCreate` que ya existe hoy.
- Mixto: `const idGrupoVenta = randomUUID();`, luego un `for` secuencial sobre `lineas` creando una `Venta` por línea (`id_jornada`, `id_cliente: id_cliente || null`, `id_grupo_venta: idGrupoVenta`, `canal_cobro: linea.canal_cobro`, `total: linea.monto`, `id_personal: payload.id_personal`, `anulado: false`), guardando cada resultado en `ventasCreadas`; después del `for`, `DetalleVenta.bulkCreate(detallesAInsertar.map((d) => ({ ...d, id_venta: ventasCreadas[0].id_venta })), { transaction: t })` (solo la primera venta del grupo carga los productos). Devolver `{ id_grupo_venta: idGrupoVenta, ventas: ventasCreadas }` desde la transacción.

En el `catch` del `POST`, agregar `if (err instanceof ErrorValidacionLineas) return NextResponse.json({ error: err.message }, { status: 400 });` antes del `if (err instanceof ErrorNegocio)` existente. En el `return` final: si el resultado de la transacción tiene `id_grupo_venta`, `NextResponse.json(resultado, { status: 201 })`; si es la venta legada, mantener `NextResponse.json(venta, { status: 201 })` como hoy.

- [ ] **Step 4: Correr los tests para verificar que pasan**

Run: `npx vitest run tests/ventas.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/ventas/route.js tests/ventas.test.ts
git commit -m "feat: accept a lineas array for mixed-payment sales in POST /api/ventas"
```

---

## Task 4: Anulación en grupo con reposición de stock única (`PATCH /api/ventas/[id]/anular`)

**Files:**
- Modify: `src/app/api/ventas/[id]/anular/route.js`
- Test: `tests/ventas.test.ts` (append)

**Interfaces:**
- Consumes: la respuesta de creación mixta de Task 3 (`POST /api/ventas` con `lineas`).
- Produces: `PATCH /api/ventas/:id/anular` — para una venta sin grupo, igual comportamiento que hoy (`200` con una `Venta`, `404` si no existe o ya está anulada); para una línea de un grupo, `200` con `{ id_grupo_venta, ventas: Venta[] }` (todas las líneas del grupo, ya anuladas, stock repuesto una sola vez), `404` si el grupo ya estaba anulado (incluso por una anulación concurrente que ganó la carrera).

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// append a tests/ventas.test.ts
import { PATCH as anularPATCH } from '@/app/api/ventas/[id]/anular/route';

function reqPatch(url: string, token: string, body: unknown) {
  return new Request(url, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

describe('PATCH /api/ventas/[id]/anular — venta mixta', () => {
  it('anulando una línea del grupo anula todas las líneas y repone el stock una sola vez', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const creado = await (await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 2 }],
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 25 }, { canal_cobro: 'QR', monto: 15 }],
      }))).json();
      registrarIdsVentaDePrueba(creado.ventas.map((v: { id_venta: number }) => v.id_venta));

      const res = await anularPATCH(
        reqPatch(`http://localhost/api/ventas/${creado.ventas[0].id_venta}/anular`, token, { motivo: 'test' }),
        { params: Promise.resolve({ id: String(creado.ventas[0].id_venta) }) }
      );
      expect(res.status).toBe(200);

      const lineas = await Venta.findAll({ where: { id_grupo_venta: creado.id_grupo_venta } });
      expect(lineas).toHaveLength(2);
      expect(lineas.every((v) => v.get('anulado') === true)).toBe(true);

      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10); // repuesto, no 12 (no se repuso dos veces)
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('dos anulaciones concurrentes sobre el mismo grupo: una 200, la otra 404', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 10, stock: 10 });
      const creado = await (await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 1 }],
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 6 }, { canal_cobro: 'QR', monto: 4 }],
      }))).json();
      registrarIdsVentaDePrueba(creado.ventas.map((v: { id_venta: number }) => v.id_venta));

      const [r1, r2] = await Promise.all([
        anularPATCH(reqPatch(`http://localhost/api/ventas/${creado.ventas[0].id_venta}/anular`, token, { motivo: 'c1' }), { params: Promise.resolve({ id: String(creado.ventas[0].id_venta) }) }),
        anularPATCH(reqPatch(`http://localhost/api/ventas/${creado.ventas[1].id_venta}/anular`, token, { motivo: 'c2' }), { params: Promise.resolve({ id: String(creado.ventas[1].id_venta) }) }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 404]);

      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10); // repuesto una sola vez, no dos
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('una venta simple se anula sola (regresión, sin grupo)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 10, stock: 5 });
      const creado = await (await ventasPOST(reqBody('http://localhost/api/ventas', token, { items: [{ id_producto, cantidad: 1 }], canal_cobro: 'QR' }))).json();
      registrarIdsVentaDePrueba([creado.id_venta]);
      const res = await anularPATCH(reqPatch(`http://localhost/api/ventas/${creado.id_venta}/anular`, token, { motivo: 'test' }), { params: Promise.resolve({ id: String(creado.id_venta) }) });
      expect(res.status).toBe(200);
      const segundaVez = await anularPATCH(reqPatch(`http://localhost/api/ventas/${creado.id_venta}/anular`, token, { motivo: 'otra vez' }), { params: Promise.resolve({ id: String(creado.id_venta) }) });
      expect(segundaVez.status).toBe(404);
    } finally { await cerrarJornada(id_jornada, token); }
  });
});
```

- [ ] **Step 2: Correr los tests para verificar que fallan**

Run: `npx vitest run tests/ventas.test.ts`
Expected: FAIL — solo se anula la primera línea; el stock se repone de más o de menos.

- [ ] **Step 3: Implementar el cascade con bloqueo en `PATCH` de `src/app/api/ventas/[id]/anular/route.js`**

Reemplazar el cuerpo del handler: cargar `const ventaExistente = await Venta.findByPk(id);` y 404 si no existe (quitar el chequeo de `ventaExistente.anulado` de aquí — se revalida después del lock, dentro de la transacción, igual que en `pagos/[id]/anular/route.js`). Definir `const where = ventaExistente.id_grupo_venta ? { id_grupo_venta: ventaExistente.id_grupo_venta } : { id_venta: ventaExistente.id_venta };` y una clase local `class ErrorNegocio extends Error {}`. Luego:

```js
try {
  const ventas = await sequelize.transaction(async (t) => {
    const lineas = await Venta.findAll({ where, transaction: t, lock: t.LOCK.UPDATE });
    if (lineas.length === 0 || lineas.some((l) => l.anulado)) {
      throw new ErrorNegocio('No encontrado');
    }

    const idsGrupo = lineas.map((l) => l.id_venta);
    const detalles = await DetalleVenta.findAll({ where: { id_venta: idsGrupo }, transaction: t });
    for (const detalle of detalles) {
      const producto = await Producto.findByPk(detalle.id_producto, { transaction: t, lock: t.LOCK.UPDATE });
      if (producto) {
        await producto.update({ stock: producto.stock + detalle.cantidad }, { transaction: t });
      }
    }

    await Venta.update(
      { anulado: true, motivo_anulacion: motivo, anulado_por: payload.id_personal, anulado_at: new Date() },
      { where, transaction: t }
    );
    return Venta.findAll({ where, transaction: t });
  });

  if (!ventaExistente.id_grupo_venta) {
    return NextResponse.json(ventas[0]);
  }
  return NextResponse.json({ id_grupo_venta: ventaExistente.id_grupo_venta, ventas });
} catch (err) {
  if (err instanceof ErrorNegocio) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }
  throw err;
}
```

Como `detalles` se busca por **todos** los ids del grupo y solo la fila primaria tiene filas en `detalle_ventas`, el stock se repone una sola vez sin necesidad de saber cuál fila es la primaria.

- [ ] **Step 4: Correr los tests para verificar que pasan**

Run: `npx vitest run tests/ventas.test.ts`
Expected: PASS (todos los tests del archivo, Tasks 3 + 4). Si el test de concurrencia es inestable (las dos devuelven 200 alguna vez), investigar con systematic-debugging — no reintentar hasta que pase.

- [ ] **Step 5: Correr toda la suite**

Run: `npm test`
Expected: PASS, sin regresiones.

- [ ] **Step 6: Commit**

```bash
git add "src/app/api/ventas/[id]/anular/route.js" tests/ventas.test.ts
git commit -m "feat: cascade anulación to every línea of a venta mixta's group, restoring stock once"
```

---

## Task 5: Caja actual — pasar `id_grupo_venta` por el timeline unificado

**Files:**
- Modify: `src/lib/db/movimientosUnificados.js`
- Modify: `src/app/dashboard/jornadas-caja/CajaActual.tsx`
- Test: `tests/movimientosUnificados.test.ts` (append)

**Interfaces:**
- Consumes: la respuesta de creación mixta de Task 3.
- Produces: cada fila `VENTA` del timeline unificado trae `id_grupo_venta` (string | null), igual que las filas `PAGO` ya traen `id_grupo_pago`.

- [ ] **Step 1: Escribir el test que falla**

```ts
// append a tests/movimientosUnificados.test.ts
it('expone id_grupo_venta en las filas VENTA para que la pantalla de Caja pueda advertir una venta mixta', async () => {
  const token = await tokenPara(['ADMIN'], ID_ADMIN);
  const { id_jornada } = await abrirJornadaDePrueba(token, 0);
  try {
    const { id_producto } = await crearProductoDePrueba({ precio: 10, stock: 10 });
    const mixta = await (await ventasPOST(reqBody('http://localhost/api/ventas', 'POST', token, {
      items: [{ id_producto, cantidad: 1 }],
      lineas: [{ canal_cobro: 'EFECTIVO', monto: 6 }, { canal_cobro: 'QR', monto: 4 }],
    }))).json();
    registrarIdsVentaDePrueba(mixta.ventas.map((v: { id_venta: number }) => v.id_venta));
    const simple = await (await ventasPOST(reqBody('http://localhost/api/ventas', 'POST', token, { items: [{ id_producto, cantidad: 1 }], canal_cobro: 'TARJETA' }))).json();
    registrarIdsVentaDePrueba([simple.id_venta]);

    const resultado = await listarMovimientosUnificados(id_jornada, {});
    const filaMixta = resultado.data.find((f: { origen: string; id: number }) => f.origen === 'VENTA' && f.id === mixta.ventas[0].id_venta) as { id_grupo_venta: string | null } | undefined;
    const filaSimple = resultado.data.find((f: { origen: string; id: number }) => f.origen === 'VENTA' && f.id === simple.id_venta) as { id_grupo_venta: string | null } | undefined;

    expect(filaMixta?.id_grupo_venta).toBe(mixta.id_grupo_venta);
    expect(filaSimple?.id_grupo_venta).toBeNull();
  } finally {
    await cerrarJornada(id_jornada, token);
  }
});
```

Nota: el `reqBody` de este archivo ya existe con la firma `(url, method, token, body)` (distinta de la de `tests/pagos.test.ts`, que es `(url, token, body)` porque solo hace `POST`) — usar la firma de 4 argumentos que ya está en este archivo, no la de 3. Este test necesita además los imports `POST as ventasPOST` desde `@/app/api/ventas/route`, `crearProductoDePrueba`/`limpiarProductosDePrueba` desde `./helpers/producto`, y `registrarIdsVentaDePrueba`/`limpiarVentasDePrueba` desde `./helpers/venta`, agregados al principio de `tests/movimientosUnificados.test.ts`. Extender el `afterAll` existente (hoy solo `limpiarRegistrosDePrueba`) para que también llame `limpiarVentasDePrueba()` y `limpiarProductosDePrueba()`, en ese orden, después de `limpiarRegistrosDePrueba()`.

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `npx vitest run tests/movimientosUnificados.test.ts`
Expected: FAIL — `filaMixta?.id_grupo_venta` es `undefined`.

- [ ] **Step 3: Agregar la columna al `BASE_UNION` de `movimientosUnificados.js`**

Agregar `NULL::uuid AS id_grupo_venta` a las ramas `MOVIMIENTO` y `PAGO` del `UNION ALL`, y `v.id_grupo_venta` a la rama `VENTA` (reemplazando el `NULL::uuid` que esa rama pone hoy en la posición de `id_grupo_pago` — ahora cada rama tiene **dos** columnas de grupo: `id_grupo_pago` y `id_grupo_venta`, cada una `NULL` salvo en su origen correspondiente). Agregar `id_grupo_venta: f.id_grupo_venta,` al objeto que devuelve el `filas.map(...)`.

- [ ] **Step 4: Agregar el campo a `CajaActual.tsx` y extender la advertencia de anular**

En el type `FilaMovimiento`, agregar `id_grupo_venta: string | null;` junto a `id_grupo_pago`. En el `ConfirmDialog` de anular, cambiar la condición `anulando.id_grupo_pago ? ... : ...` a `(anulando.id_grupo_pago || anulando.id_grupo_venta) ? ... : ...`, generalizando el texto de "Este pago es mixto" a "Esta operación es mixta" (ya no es específico de pagos).

- [ ] **Step 5: Correr el test para verificar que pasa, y la suite completa**

Run: `npx vitest run tests/movimientosUnificados.test.ts && npm test`
Expected: PASS, sin regresiones.

- [ ] **Step 6: Commit**

```bash
git add src/lib/db/movimientosUnificados.js src/app/dashboard/jornadas-caja/CajaActual.tsx tests/movimientosUnificados.test.ts
git commit -m "feat: surface id_grupo_venta in the unified caja timeline"
```

---

## Task 6: Frontend — formulario de venta mixta y tabla agrupada

**Files:**
- Modify: `src/app/dashboard/ventas/PageClient.tsx`

**Interfaces:**
- Consumes: la forma `VentaAgrupada` del `GET /api/ventas` de Task 2, el body mixto de `POST /api/ventas` de Task 3, el cascade de `PATCH /api/ventas/:id/anular` de Task 4.

- [ ] **Step 1: Reemplazar el tipo `Venta`/`VentaDetalle` por la forma agrupada**

```ts
type LineaVenta = { id_venta: number; canal_cobro: string; monto: string; anulado: boolean };
type ProductoLinea = { id_detalle: number; cantidad: number; precio_unitario: string; es_mayoreo: boolean; subtotal: string; producto: { nombre: string } };
type VentaAgrupada = {
  grupo_key: string;
  id_grupo_venta: string | null;
  fecha_venta: string;
  monto_total: string;
  anulado: boolean;
  cliente: { nombre: string; apellido: string; telefono: string } | null;
  lineas: LineaVenta[];
  productos: ProductoLinea[];
};
```
Quitar los tipos `DetalleVentaDTO`/`VentaDetalle` viejos (ya no se usan: `productos` viene en la propia fila agrupada). Cambiar `useCrudResource<Venta>('ventas')` a `useCrudResource<VentaAgrupada>('ventas')`, y `idKey={(v) => v.id_venta}` a `idKey={(v) => v.grupo_key}`.

- [ ] **Step 2: Simplificar "Ver detalle" para que no haga una llamada aparte**

Quitar `cargandoDetalle`, la función `verDetalle` y su `api.get('/ventas/${...}')`. El botón "Ver detalle" pasa a llamar `setViendoDetalle(venta)` directo (la fila agrupada ya trae `productos`/`cliente`/`monto_total`). El modal de detalle lee `viendoDetalle.productos` (en vez de `.detalles`) y `viendoDetalle.monto_total` (en vez de `.total`) para el total.

- [ ] **Step 3: Agregar estado de venta mixta** (mismo patrón que `PageClient.tsx` de Pagos)

```ts
const [esMixta, setEsMixta] = useState(false);
const [lineasMixtas, setLineasMixtas] = useState<{ canal_cobro: string; monto: string }[]>([{ canal_cobro: '', monto: '' }, { canal_cobro: '', monto: '' }]);
const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
```
Resetear `esMixta`/`lineasMixtas` en `abrirModal()` y tras un submit exitoso. Agregar un toggle `alternarExpandido(grupoKey)` igual al de Pagos.

- [ ] **Step 4: Ramificar `handleSubmit` sobre `esMixta`**

Cuando `esMixta` es `true`, validar client-side que cada línea tenga `canal_cobro` y `monto > 0` (igual que Pagos) y llamar `crear({ id_cliente: ..., items: itemsValidos, lineas: lineasMixtas.map((l) => ({ canal_cobro: l.canal_cobro, monto: l.monto })) })` en vez del payload legado `{ id_cliente, canal_cobro, items }`. El camino legado (`esMixta === false`) se mantiene exactamente igual.

- [ ] **Step 5: UI del checkbox + líneas dinámicas en el modal "Registrar venta"**

Agregar un checkbox "Venta mixta" junto al selector de "Canal de cobro". Cuando está marcado, ocultar el `FormField` de "Canal de cobro" (el canal ahora es por línea) y mostrar `lineasMixtas.map(...)` con el mismo patrón visual que ya usa el modal de Pagos (select de canal + input de monto por línea, botón "Quitar" deshabilitado con 2 líneas, botón "+ Agregar línea", total de las líneas mostrado junto al `totalPreview` de productos ya existente, para que el cajero vea ambos números mientras completa el formulario — el servidor es quien valida que coincidan).

- [ ] **Step 6: Fila agrupada en la tabla con "Mixto ▸"**

En la columna `canal`, igual que en Pagos: si `v.lineas.length === 1` mostrar `v.lineas[0].canal_cobro`; si no, un botón "Mixto ▾/▸" que alterna `expandidos` y, expandido, una lista de `${l.canal_cobro}: ${Number(l.monto).toFixed(2)}` por línea. La columna `total` lee `Number(v.monto_total).toFixed(2)`, y `estado`/el botón de anular leen `v.anulado`.

- [ ] **Step 7: Anular — pasar la primera línea y ajustar el texto de confirmación**

`anular(motivo)` llama `cerrar(anulando.lineas[0].id_venta, { motivo })` (el backend ya hace cascade desde cualquier línea). En el `ConfirmDialog`, cuando `anulando.lineas.length > 1`, mencionar que se anularán las `anulando.lineas.length` líneas y que el stock se repone igual (mismo texto que hoy, generalizado); si no, mantener el texto actual.

- [ ] **Step 8: Verificación manual en el navegador**

Run: `npm run dev`, abrir `/dashboard/ventas` como ADMIN o RECEPCION. Verificar:
- Una venta normal (sin marcar "Venta mixta") se registra y lista igual que antes.
- Marcar "Venta mixta" muestra 2 líneas; agregar una tercera; "Quitar" deshabilitado en 2; el total de líneas se actualiza al escribir.
- Registrar una venta mixta cuya suma de líneas coincide con el total de productos: aparece una fila "Mixto" con el total correcto; expandirla muestra las líneas.
- Registrar una que NO coincide: el servidor la rechaza (toast de error), no se crea ninguna fila, el stock no cambia.
- "Ver detalle" de una fila mixta muestra los productos correctos y el total correcto sin esperar una segunda carga.
- Anular la fila mixta anula toda la operación y repone el stock una sola vez; anular una venta simple sigue igual que antes.

- [ ] **Step 9: Commit**

```bash
git add src/app/dashboard/ventas/PageClient.tsx
git commit -m "feat: add mixed-payment form and grouped table to the Ventas screen"
```
