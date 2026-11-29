import { describe, it, expect, afterAll } from 'vitest';
import { Venta, Producto } from '@/lib/db/models';
import { POST as ventasPOST } from '@/app/api/ventas/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearProductoDePrueba, limpiarProductosDePrueba } from './helpers/producto';
import { registrarIdsVentaDePrueba, limpiarVentasDePrueba } from './helpers/venta';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { PATCH as anularPATCH } from '@/app/api/ventas/[id]/anular/route';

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

  it('rechaza una línea con monto <= 0, sin crear filas ni tocar stock', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 1 }],
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 0 }, { canal_cobro: 'QR', monto: 20 }],
      }));
      expect(res.status).toBe(400);
      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rechaza una línea con canal_cobro inválido, sin crear filas ni tocar stock', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 20, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 1 }],
        lineas: [{ canal_cobro: 'BITCOIN', monto: 10 }, { canal_cobro: 'QR', monto: 10 }],
      }));
      expect(res.status).toBe(400);
      const producto = await Producto.findByPk(id_producto);
      expect(producto!.get('stock')).toBe(10);
    } finally { await cerrarJornada(id_jornada, token); }
  });

  it('rechaza una línea con más de 2 decimales, aunque la suma redondeada coincida con el total', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_producto } = await crearProductoDePrueba({ precio: 10, stock: 10 });
      const res = await ventasPOST(reqBody('http://localhost/api/ventas', token, {
        items: [{ id_producto, cantidad: 2 }], // total = 20
        lineas: [{ canal_cobro: 'EFECTIVO', monto: 10.005 }, { canal_cobro: 'QR', monto: 9.995 }],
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
