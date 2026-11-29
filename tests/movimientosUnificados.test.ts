import { describe, it, expect, afterAll } from 'vitest';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { MovimientoCaja, Venta } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba, limpiarRegistrosDePrueba } from './helpers/registro';
import { crearProductoDePrueba, limpiarProductosDePrueba } from './helpers/producto';
import { registrarIdsVentaDePrueba, limpiarVentasDePrueba } from './helpers/venta';
import { POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { POST as pagosPOST } from '@/app/api/pagos/route';
import { POST as ventasPOST } from '@/app/api/ventas/route';
import { PATCH as anularPATCH } from '@/app/api/movimientos-caja/[id]/anular/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as movimientosUnifGET } from '@/app/api/jornadas-caja/[id]/movimientos/route';

const ID_ADMIN = 2;

afterAll(async () => {
  await limpiarRegistrosDePrueba();
  await limpiarVentasDePrueba();
  await limpiarProductosDePrueba();
});

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function registrarMovimiento(token: string, tipo: 'INGRESO' | 'EGRESO', monto: number) {
  const res = await movimientosPOST(
    reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
      tipo,
      categoria: tipo === 'INGRESO' ? 'OTROS_INGRESOS' : 'OTROS_EGRESOS',
      monto,
      concepto: 'movimientosUnificados test',
    })
  );
  return (await res.json()) as { id_movimiento: number };
}

async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    reqBody(`http://localhost/api/jornadas-caja/${id}/cerrar`, 'PATCH', token, { efectivo_contado: 999999 }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('listarMovimientosUnificados', () => {
  it('lists movimientos_caja rows, filters by tipo, and excludes anulados (empty pagos/ventas branches)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const ingreso = await registrarMovimiento(token, 'INGRESO', 20);
      await registrarMovimiento(token, 'EGRESO', 5);

      const todos = await listarMovimientosUnificados(id_jornada, {});
      expect(todos.total).toBe(2);
      expect(todos.data.every((f: { origen: string }) => f.origen === 'MOVIMIENTO')).toBe(true);
      expect(todos.data.every((f: { anulable: boolean }) => f.anulable === true)).toBe(true);

      const soloEgresos = await listarMovimientosUnificados(id_jornada, { tipo: 'EGRESO' });
      expect(soloEgresos.total).toBe(1);

      await anularPATCH(
        reqBody(`http://localhost/api/movimientos-caja/${ingreso.id_movimiento}/anular`, 'PATCH', token, {
          motivo: 'test',
        }),
        { params: Promise.resolve({ id: String(ingreso.id_movimiento) }) }
      );

      const trasAnular = await listarMovimientosUnificados(id_jornada, {});
      expect(trasAnular.total).toBe(1);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('paginates deterministically when several rows share the exact same fecha_hora', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const mismaFecha = new Date();
      await MovimientoCaja.bulkCreate([
        { id_jornada, tipo: 'INGRESO', categoria: 'OTROS_INGRESOS', monto: 1, concepto: 'a', fecha_hora: mismaFecha, id_personal: ID_ADMIN, anulado: false },
        { id_jornada, tipo: 'INGRESO', categoria: 'OTROS_INGRESOS', monto: 2, concepto: 'b', fecha_hora: mismaFecha, id_personal: ID_ADMIN, anulado: false },
        { id_jornada, tipo: 'INGRESO', categoria: 'OTROS_INGRESOS', monto: 3, concepto: 'c', fecha_hora: mismaFecha, id_personal: ID_ADMIN, anulado: false },
      ]);

      const primera = await listarMovimientosUnificados(id_jornada, { page: 1, limit: 2 });
      const segunda = await listarMovimientosUnificados(id_jornada, { page: 1, limit: 2 });

      expect(primera.data.map((f: { id: number }) => f.id)).toEqual(segunda.data.map((f: { id: number }) => f.id));
      expect(primera.data).toHaveLength(2);
      expect(primera.total).toBe(3);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('todos: true ignora el límite de 100 por página (lo usan los reportes)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      await registrarMovimiento(token, 'INGRESO', 1);
      await registrarMovimiento(token, 'INGRESO', 2);
      await registrarMovimiento(token, 'INGRESO', 3);

      // Con un limit chico y todos:true, el límite se ignora por completo.
      const resultado = await listarMovimientosUnificados(id_jornada, { limit: 1, todos: true });
      expect(resultado.data).toHaveLength(3);
      expect(resultado.total).toBe(3);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('une correctamente una fila de VENTA (no solo movimientos_caja)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      // La fila de venta no necesita detalle_ventas para este chequeo: el
      // UNION ALL lee directo de `ventas`, el detalle es aparte.
      const venta = await Venta.create({
        id_jornada,
        id_cliente: null,
        canal_cobro: 'QR',
        total: 99.5,
        id_personal: ID_ADMIN,
        anulado: false,
      });

      const resultado = await listarMovimientosUnificados(id_jornada, {});
      const idVenta = (venta as unknown as { id_venta: number }).id_venta;
      const fila = resultado.data.find((f: { origen: string; id: number }) => f.origen === 'VENTA' && f.id === idVenta);

      expect(fila).toBeDefined();
      expect(fila?.tipo).toBe('INGRESO');
      expect(fila?.categoria).toBe('VENTA_PRODUCTOS');
      expect(fila?.canal_cobro).toBe('QR');
      expect(Number(fila?.monto)).toBe(99.5);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('expone id_grupo_pago en las filas PAGO para que la pantalla de Caja pueda advertir un pago mixto', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const mixto = await (
        await pagosPOST(
          new Request('http://localhost/api/pagos', {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              id_registro,
              lineas: [
                { canal_cobro: 'EFECTIVO', monto: 100 },
                { canal_cobro: 'TARJETA', monto: 50 },
              ],
            }),
          })
        )
      ).json();
      const simple = await (
        await pagosPOST(
          new Request('http://localhost/api/pagos', {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ id_registro, monto: 30, canal_cobro: 'QR' }),
          })
        )
      ).json();

      const resultado = await listarMovimientosUnificados(id_jornada, {});
      const filaMixta = resultado.data.find(
        (f: { origen: string; id: number }) => f.origen === 'PAGO' && f.id === mixto.pagos[0].id_pago
      ) as { id_grupo_pago: string | null } | undefined;
      const filaSimple = resultado.data.find(
        (f: { origen: string; id: number }) => f.origen === 'PAGO' && f.id === simple.id_pago
      ) as { id_grupo_pago: string | null } | undefined;

      expect(filaMixta?.id_grupo_pago).toBe(mixto.id_grupo_pago);
      expect(filaSimple?.id_grupo_pago).toBeNull();
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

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
  }, 15000);
});

describe('GET /api/jornadas-caja/[id]/movimientos (route)', () => {
  it('devuelve 404 si la jornada no existe', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const res = await movimientosUnifGET(
      new Request('http://localhost/api/jornadas-caja/999999/movimientos', {
        headers: { authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });

  it('devuelve 400 si el id no es numérico', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const res = await movimientosUnifGET(
      new Request('http://localhost/api/jornadas-caja/no-es-un-id/movimientos', {
        headers: { authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ id: 'no-es-un-id' }) }
    );
    expect(res.status).toBe(400);
  });
});
