import { describe, it, expect } from 'vitest';
import { GET as exportCsvGET } from '@/app/api/jornadas-caja/export.csv/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;
const ID_OTRO = 7;

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

async function cerrar(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ efectivo_contado: 0 }),
    }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('GET /api/jornadas-caja/export.csv', () => {
  it('exports exactly the jornadas matching the historial filters', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    await cerrar(id_jornada, token);

    const res = await exportCsvGET(
      reqGet(`http://localhost/api/jornadas-caja/export.csv?estado=CERRADA&responsable=${ID_ADMIN}`, token)
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');

    const texto = await res.text();
    const lineas = texto.split('\r\n');
    expect(lineas[0]).toBe('sep=;');
    expect(lineas[1]).toBe(
      'id_jornada;fecha_apertura;fecha_cierre;responsable_apertura;responsable_cierre;estado;saldo_inicial;efectivo_esperado;efectivo_contado;diferencia;diferencia_cero'
    );
    const fila = lineas.find((l) => l.startsWith(`${id_jornada};`));
    expect(fila).toBeDefined();
    // fecha_apertura/fecha_cierre deben salir como ISO, no como el
    // Date#toString() verboso de JS ("Thu Nov 26 2026 ... (hora de Bolivia)").
    const [, fechaApertura, fechaCierre] = fila!.split(';');
    expect(fechaApertura).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(fechaCierre).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(fila).toContain(';CERRADA;');

    const resOtro = await exportCsvGET(
      reqGet(`http://localhost/api/jornadas-caja/export.csv?estado=CERRADA&responsable=${ID_OTRO}`, token)
    );
    const textoOtro = await resOtro.text();
    expect(textoOtro.includes(`${id_jornada};`)).toBe(false);
  });
});
