import { describe, it, expect } from 'vitest';
import { GET as resumenGET } from '@/app/api/jornadas-caja/[id]/resumen/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_RECEPCION = 3;

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ efectivo_contado: 0 }),
    }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

describe('GET /api/jornadas-caja/[id]/resumen', () => {
  it('returns 200 with the ABIERTA resumen for RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const res = await resumenGET(
        reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/resumen`, token),
        { params: Promise.resolve({ id: String(id_jornada) }) }
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.estado).toBe('ABIERTA');
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('returns 404 for a jornada that does not exist', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await resumenGET(
      reqGet('http://localhost/api/jornadas-caja/999999/resumen', token),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });

  it('returns 403 for ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await resumenGET(
      reqGet('http://localhost/api/jornadas-caja/1/resumen', token),
      { params: Promise.resolve({ id: '1' }) }
    );
    expect(res.status).toBe(403);
  });
});
