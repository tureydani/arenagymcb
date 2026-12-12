import { describe, it, expect } from 'vitest';
import { GET as reporteCsvGET } from '@/app/api/jornadas-caja/[id]/reporte.csv/route';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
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

describe('GET /api/jornadas-caja/[id]/reporte.csv', () => {
  it('returns a CSV whose summary rows match obtenerResumenJornada', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 50);
    await movimientosPOST(
      reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
        tipo: 'INGRESO',
        categoria: 'OTROS_INGRESOS',
        monto: 25,
        concepto: 'csv test',
      })
    );
    await cerrarPATCH(
      reqBody(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, 'PATCH', token, {
        efectivo_contado: 75,
      }),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );

    const resumen = await obtenerResumenJornada(id_jornada);

    const res = await reporteCsvGET(
      reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/reporte.csv`, token),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');

    // Response.text() decodifica UTF-8 y, por spec, descarta un BOM inicial
    // (no lo deja como carácter) — se verifica en los bytes crudos.
    const bytes = new Uint8Array(await res.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);

    const texto = await res.text();
    const lineas = texto.split('\r\n');
    expect(lineas[0]).toBe('sep=;');
    expect(texto).toContain(`Jornada;#${id_jornada}`);
    expect(texto).toContain('Fecha;Hora;Tipo;Concepto;Canal;Categoría;Monto (Bs);Responsable;Anulado');

    const filaMovimiento = lineas.find((l) => l.includes('csv test'));
    expect(filaMovimiento).toBeDefined();
    expect(filaMovimiento).toContain('INGRESO');
    expect(filaMovimiento).toContain('25.00');
    expect(filaMovimiento).toContain(';NO');
    // la hora va en formato 24h (p. ej. "19:48:10"), nunca "p. m."
    expect(filaMovimiento).not.toContain('m.');

    expect(texto).toContain(`Saldo inicial;${resumen?.saldo_inicial_efectivo}`);
    expect(texto).toContain(`Efectivo esperado;${resumen?.efectivo_esperado}`);
    expect(texto).toContain(`Efectivo contado;${resumen?.efectivo_contado}`);
    expect(texto).toContain(`Diferencia;${resumen?.diferencia}`);
  });

  it('returns 404 for a jornada that does not exist', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const res = await reporteCsvGET(
      reqGet('http://localhost/api/jornadas-caja/999999/reporte.csv', token),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });
});
