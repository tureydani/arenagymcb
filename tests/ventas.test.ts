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
