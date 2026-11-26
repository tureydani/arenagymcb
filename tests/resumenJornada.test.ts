import { describe, it, expect } from 'vitest';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { VJornadaResumen } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { PATCH as anularPATCH } from '@/app/api/movimientos-caja/[id]/anular/route';

const ID_ADMIN = 2;

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function registrarMovimiento(token: string, monto: number) {
  const res = await movimientosPOST(
    reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
      tipo: 'INGRESO',
      categoria: 'OTROS_INGRESOS',
      monto,
      concepto: 'resumenJornada test',
    })
  );
  return (await res.json()) as { id_movimiento: number };
}

describe('obtenerResumenJornada', () => {
  it('ABIERTA: matches v_jornada_resumen for the live breakdown', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 100);
    try {
      await registrarMovimiento(token, 50);

      const resumen = await obtenerResumenJornada(id_jornada);
      const vista = await VJornadaResumen.findByPk(id_jornada);

      expect(resumen?.estado).toBe('ABIERTA');
      expect(resumen?.otros_ingresos_efectivo).toBe(vista?.get('otros_ingresos_efectivo'));
      expect(resumen?.ingresos_efectivo).toBe(vista?.get('ingresos_efectivo'));
      expect(resumen?.efectivo_esperado).toBe(vista?.get('efectivo_esperado_calculado'));
      expect(resumen?.anulaciones_posteriores).toBeNull();
    } finally {
      await cerrarPATCH(
        reqBody(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, 'PATCH', token, {
          efectivo_contado: 150,
        }),
        { params: Promise.resolve({ id: String(id_jornada) }) }
      );
    }
  });

  it('CERRADA: frozen totals + anulaciones posteriores, unaffected by a post-close anulación', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);

    const { id_movimiento } = await registrarMovimiento(token, 30);

    const cierreRes = await cerrarPATCH(
      reqBody(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, 'PATCH', token, {
        efectivo_contado: 30,
      }),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );
    const cierre = await cierreRes.json();
    expect(Number(cierre.diferencia)).toBe(0);

    await anularPATCH(
      reqBody(`http://localhost/api/movimientos-caja/${id_movimiento}/anular`, 'PATCH', token, {
        motivo: 'anulación posterior al cierre (test)',
      }),
      { params: Promise.resolve({ id: String(id_movimiento) }) }
    );

    const resumen = await obtenerResumenJornada(id_jornada);

    expect(resumen?.estado).toBe('CERRADA');
    expect(Number(resumen?.efectivo_esperado)).toBe(Number(cierre.efectivo_esperado));
    expect(Number(resumen?.efectivo_contado)).toBe(Number(cierre.efectivo_contado));
    expect(Number(resumen?.diferencia)).toBe(Number(cierre.diferencia));
    expect(resumen?.anulaciones_posteriores?.cantidad).toBe(1);
    expect(resumen?.anulaciones_posteriores?.monto).toBe('30.00');
    expect(resumen?.anulaciones_posteriores?.detalle[0]?.origen).toBe('MOVIMIENTO');
  });

  it('returns null for a jornada that does not exist', async () => {
    const resumen = await obtenerResumenJornada(999999);
    expect(resumen).toBeNull();
  });
});
