import { describe, it, expect } from 'vitest';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { MovimientoCaja } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { PATCH as anularPATCH } from '@/app/api/movimientos-caja/[id]/anular/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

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
});
