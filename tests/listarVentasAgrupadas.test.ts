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
