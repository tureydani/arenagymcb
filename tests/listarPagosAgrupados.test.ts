import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { listarPagosAgrupados } from '@/lib/db/listarPagosAgrupados';
import { Pago } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba, limpiarRegistrosDePrueba } from './helpers/registro';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as pagosGET } from '@/app/api/pagos/route';

const ID_ADMIN = 2;

afterAll(limpiarRegistrosDePrueba);

type PagoAgrupadoTest = { lineas: unknown[]; monto_total: string; id_grupo_pago: string | null; anulado: boolean };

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

describe('listarPagosAgrupados', () => {
  it('groups lines sharing id_grupo_pago into a single logical row', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const grupo = randomUUID();
      await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 100, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });
      await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 50, canal_cobro: 'TARJETA', id_personal: ID_ADMIN, anulado: false });
      await Pago.create({ id_registro, id_jornada, monto: 30, canal_cobro: 'QR', id_personal: ID_ADMIN, anulado: false });

      const { data, total } = await listarPagosAgrupados({ idJornada: id_jornada });

      expect(total).toBe(2);
      const mixto = (data as PagoAgrupadoTest[]).find((p) => p.lineas.length === 2)!;
      expect(Number(mixto.monto_total)).toBe(150);
      expect(mixto.id_grupo_pago).toBe(grupo);
      expect(mixto.anulado).toBe(false);
      const simple = (data as PagoAgrupadoTest[]).find((p) => p.lineas.length === 1)!;
      expect(Number(simple.monto_total)).toBe(30);
      expect(simple.id_grupo_pago).toBeNull();
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('paginates by logical group, not by physical row (no group split across a page boundary)', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      for (let i = 0; i < 3; i++) {
        const grupo = randomUUID();
        await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 10, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });
        await Pago.create({ id_registro, id_jornada, id_grupo_pago: grupo, monto: 20, canal_cobro: 'TARJETA', id_personal: ID_ADMIN, anulado: false });
      }

      const { data, total } = await listarPagosAgrupados({ idJornada: id_jornada, page: 1, limit: 2 });

      expect(total).toBe(3);
      expect(data).toHaveLength(2);
      expect((data as PagoAgrupadoTest[]).every((p) => p.lineas.length === 2)).toBe(true);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('q filters by cliente nombre/apellido/telefono and can match zero groups', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      await Pago.create({ id_registro, id_jornada, monto: 10, canal_cobro: 'EFECTIVO', id_personal: ID_ADMIN, anulado: false });

      const sinMatch = await listarPagosAgrupados({ idJornada: id_jornada, q: 'nadie-coincide-xyz' });
      expect(sinMatch.total).toBe(0);

      const conMatch = await listarPagosAgrupados({ idJornada: id_jornada, q: 'Test' });
      expect(conMatch.total).toBe(1);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});

describe('GET /api/pagos (route)', () => {
  it('responds 200 with the grouped shape for a role with pagos.ver (RECEPCION)', async () => {
    const token = await tokenPara(['RECEPCION'], ID_ADMIN);
    const res = await pagosGET(new Request('http://localhost/api/pagos', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('403s for a role without pagos.ver (ENTRENADOR)', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ADMIN);
    const res = await pagosGET(new Request('http://localhost/api/pagos', { headers: { authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(403);
  });
});
