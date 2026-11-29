import { describe, it, expect, afterAll } from 'vitest';
import { Pago } from '@/lib/db/models';
import { POST as pagosPOST } from '@/app/api/pagos/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba, limpiarRegistrosDePrueba } from './helpers/registro';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

afterAll(limpiarRegistrosDePrueba);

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

  it('rejects a mixed payload with a missing or non-numeric monto (400, not a DB error)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);

      const sinMonto = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, {
          id_registro,
          lineas: [{ canal_cobro: 'EFECTIVO' }, { canal_cobro: 'TARJETA', monto: 50 }],
        })
      );
      expect(sinMonto.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(0);

      const montoTexto = await pagosPOST(
        reqBody('http://localhost/api/pagos', token, {
          id_registro,
          lineas: [
            { canal_cobro: 'EFECTIVO', monto: 'abc' },
            { canal_cobro: 'TARJETA', monto: 50 },
          ],
        })
      );
      expect(montoTexto.status).toBe(400);
      expect(await Pago.count({ where: { id_registro } })).toBe(0);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('rejects a legacy single payload with a non-numeric monto (400, not a DB error)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const res = await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 'abc', canal_cobro: 'QR' }));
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

describe('PATCH /api/pagos/[id]/anular — pago mixto', () => {
  function reqPatch(url: string, token: string, body: unknown) {
    return new Request(url, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('anulando una línea del grupo anula todas las líneas', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (
        await pagosPOST(
          reqBody('http://localhost/api/pagos', token, {
            id_registro,
            lineas: [
              { canal_cobro: 'EFECTIVO', monto: 100 },
              { canal_cobro: 'TARJETA', monto: 50 },
            ],
          })
        )
      ).json();

      const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
      const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[0].id_pago}/anular`, token, { motivo: 'test' }), {
        params: Promise.resolve({ id: String(creado.pagos[0].id_pago) }),
      });
      expect(res.status).toBe(200);

      const lineas = await Pago.findAll({ where: { id_grupo_pago: creado.id_grupo_pago } });
      expect(lineas).toHaveLength(2);
      expect(lineas.every((p) => p.get('anulado') === true)).toBe(true);
      expect(new Set(lineas.map((p) => p.get('anulado_por')))).toEqual(new Set([ID_ADMIN]));
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('no afecta un grupo distinto', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const grupoA = await (
        await pagosPOST(
          reqBody('http://localhost/api/pagos', token, {
            id_registro,
            lineas: [
              { canal_cobro: 'EFECTIVO', monto: 10 },
              { canal_cobro: 'QR', monto: 10 },
            ],
          })
        )
      ).json();
      const grupoB = await (
        await pagosPOST(
          reqBody('http://localhost/api/pagos', token, {
            id_registro,
            lineas: [
              { canal_cobro: 'EFECTIVO', monto: 20 },
              { canal_cobro: 'QR', monto: 20 },
            ],
          })
        )
      ).json();

      const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
      await anularPATCH(reqPatch(`http://localhost/api/pagos/${grupoA.pagos[0].id_pago}/anular`, token, { motivo: 'test' }), {
        params: Promise.resolve({ id: String(grupoA.pagos[0].id_pago) }),
      });

      const lineasB = await Pago.findAll({ where: { id_grupo_pago: grupoB.id_grupo_pago } });
      expect(lineasB.every((p) => p.get('anulado') === false)).toBe(true);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('dos anulaciones concurrentes sobre el mismo grupo: una 200, la otra 404 (sin doble auditoría)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (
        await pagosPOST(
          reqBody('http://localhost/api/pagos', token, {
            id_registro,
            lineas: [
              { canal_cobro: 'EFECTIVO', monto: 10 },
              { canal_cobro: 'QR', monto: 10 },
            ],
          })
        )
      ).json();

      const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
      const [r1, r2] = await Promise.all([
        anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[0].id_pago}/anular`, token, { motivo: 'concurrente-1' }), {
          params: Promise.resolve({ id: String(creado.pagos[0].id_pago) }),
        }),
        anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[1].id_pago}/anular`, token, { motivo: 'concurrente-2' }), {
          params: Promise.resolve({ id: String(creado.pagos[1].id_pago) }),
        }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 404]);

      const lineas = await Pago.findAll({ where: { id_grupo_pago: creado.id_grupo_pago } });
      expect(lineas.every((p) => p.get('anulado') === true)).toBe(true);
      expect(new Set(lineas.map((p) => p.get('motivo_anulacion'))).size).toBe(1);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('un pago simple se anula solo (regresión, sin grupo) y una segunda vez da 404', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 40, canal_cobro: 'QR' }))).json();

      const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
      const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, token, { motivo: 'test' }), {
        params: Promise.resolve({ id: String(creado.id_pago) }),
      });
      expect(res.status).toBe(200);

      const segundaVez = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, token, { motivo: 'otra vez' }), {
        params: Promise.resolve({ id: String(creado.id_pago) }),
      });
      expect(segundaVez.status).toBe(404);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  // Regla de autorización actual de esta ruta: exigirRol(['ADMIN']) (no hay
  // permisos.js en esta base — ver ledger Task 1). RECEPCION no es ADMIN,
  // así que debe seguir recibiendo 403, igual que antes de este cambio.
  it('403 para RECEPCION (exigirRol admite solo ADMIN)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro, monto: 40, canal_cobro: 'QR' }))).json();
      const tokenRecepcion = await tokenPara(['RECEPCION'], ID_ADMIN);

      const { PATCH: anularPATCH } = await import('@/app/api/pagos/[id]/anular/route');
      const res = await anularPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, tokenRecepcion, { motivo: 'test' }), {
        params: Promise.resolve({ id: String(creado.id_pago) }),
      });
      expect(res.status).toBe(403);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});
