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
    expect(res.headers.get('content-type')).toContain('utf-16le');

    // UTF-16LE con BOM: los dos primeros bytes son FF FE (little-endian) y
    // no se decodifican como UTF-8, por eso se leen los bytes crudos y se
    // decodifican manualmente en vez de usar `res.text()`.
    const bytes = new Uint8Array(await res.clone().arrayBuffer());
    expect([...bytes.slice(0, 2)]).toEqual([0xff, 0xfe]);

    const texto = Buffer.from(bytes).toString('utf16le').slice(1); // slice: descarta el BOM
    const lineas = texto.split('\r\n');
    expect(lineas[0]).not.toBe('sep=;');
    expect(texto).toContain(`Jornada\t#${id_jornada}`);
    expect(texto).toContain('Fecha\tHora\tTipo\tConcepto\tCanal\tCategoría\tMonto (Bs)\tResponsable\tAnulado');

    const filaMovimiento = lineas.find((l) => l.includes('csv test'));
    expect(filaMovimiento).toBeDefined();
    expect(filaMovimiento).toContain('INGRESO');
    expect(filaMovimiento).toContain('25.00');
    expect(filaMovimiento).toContain('\tNO');
    // la hora va en formato 24h (p. ej. "19:48:10"), nunca "p. m."
    expect(filaMovimiento).not.toContain('m.');

    expect(texto).toContain(`Saldo inicial\t${resumen?.saldo_inicial_efectivo}`);
    expect(texto).toContain(`Efectivo esperado\t${resumen?.efectivo_esperado}`);
    expect(texto).toContain(`Efectivo contado\t${resumen?.efectivo_contado}`);
    expect(texto).toContain(`Diferencia\t${resumen?.diferencia}`);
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
