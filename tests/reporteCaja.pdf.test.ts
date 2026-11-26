import { describe, it, expect } from 'vitest';
import { generarReportePdfJornada } from '@/lib/pdf/reporteCaja';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { JornadaCaja } from '@/lib/db/models';
import { GET as reportePdfGET } from '@/app/api/jornadas-caja/[id]/reporte.pdf/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('generarReportePdfJornada', () => {
  it('produces a real PDF buffer end to end', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 50);
    await movimientosPOST(
      reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
        tipo: 'INGRESO',
        categoria: 'OTROS_INGRESOS',
        monto: 25,
        concepto: 'pdf test',
      })
    );
    await cerrarPATCH(
      reqBody(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, 'PATCH', token, {
        efectivo_contado: 75,
      }),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );

    const jornada = await JornadaCaja.findByPk(id_jornada);
    const resumen = await obtenerResumenJornada(id_jornada);

    const buffer = await generarReportePdfJornada({
      jornada,
      resumen,
      movimientos: [],
      exportadoPor: 'Test Suite',
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(0);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('route returns 404 for a jornada that does not exist', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const res = await reportePdfGET(
      reqGet('http://localhost/api/jornadas-caja/999999/reporte.pdf', token),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });
});
