import { describe, it, expect } from 'vitest';
import { Pago } from '@/lib/db/models';
import { POST as pagosPOST } from '@/app/api/pagos/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba } from './helpers/registro';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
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

describe('POST /api/pagos — pago mixto', () => {
  it('creates N rows sharing one id_grupo_pago for a mixed payload', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, {
          id_registro,
          lineas: [
            { canal_cobro: 'EFECTIVO', monto: 100 },
            { canal_cobro: 'TARJETA', monto: 50 },
          ],
        })
      );
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.pagos).toHaveLength(2);
      expect(body.id_grupo_pago).toBeTruthy();
      expect(body.pagos.every((p: { id_grupo_pago: string }) => p.id_grupo_pago === body.id_grupo_pago)).toBe(true);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('rejects a mixed payload with fewer than 2 líneas and creates zero rows', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const antes = await Pago.count({ where: { id_registro } });
      const res = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, { id_registro, lineas: [{ canal_cobro: 'EFECTIVO', monto: 100 }] })
      );
      expect(res.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(antes);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('rejects a mixed payload with an invalid línea and creates zero rows (atomic)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, {
          id_registro,
          lineas: [
            { canal_cobro: 'EFECTIVO', monto: 100 },
            { canal_cobro: 'EFECTIVO', monto: -5 },
          ],
        })
      );
      expect(res.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(0);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('rejects a mixed payload with an invalid canal_cobro and creates zero rows', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, {
          id_registro,
          lineas: [
            { canal_cobro: 'EFECTIVO', monto: 100 },
            { canal_cobro: 'BITCOIN', monto: 50 },
          ],
        })
      );
      expect(res.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(0);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('keeps the legacy single-canal payload working unchanged', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 75, canal_cobro: 'QR' }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id_grupo_pago).toBeFalsy();
      expect(Number(body.monto)).toBe(75);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});
