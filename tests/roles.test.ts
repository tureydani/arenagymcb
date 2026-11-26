import { describe, it, expect } from 'vitest';
import { GET as jornadasGET, POST as jornadasPOST } from '@/app/api/jornadas-caja/route';
import { GET as abiertaGET } from '@/app/api/jornadas-caja/abierta/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as movimientosGET, POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';

// id_personal_apertura/id_personal_cierre son FK reales a `personal` — un
// id inventado (el default 1 de tokenPara) rompe el INSERT en cuanto el
// test realmente abre una jornada. recepcion1 (seed) es un id estable.
const ID_RECEPCION = 3;

// Los handlers GET no declaran el parámetro `request` hoy; la Task 2 se lo
// agrega (necesita leer el header de autorización), así que estos casts
// permiten llamarlos con un Request real aunque el tipo actual no lo liste.
const llamarJornadasGET = jornadasGET as unknown as (request: Request) => Promise<Response>;
const llamarAbiertaGET = abiertaGET as unknown as (request: Request) => Promise<Response>;
const llamarMovimientosGET = movimientosGET as unknown as (request: Request) => Promise<Response>;

function reqGet(url: string, token?: string) {
  return new Request(url, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function cerrarJornada(idJornada: number, token: string) {
  const req = reqBody(`http://localhost/api/jornadas-caja/${idJornada}/cerrar`, 'PATCH', token, {
    efectivo_contado: 0,
  });
  await cerrarPATCH(req, { params: Promise.resolve({ id: String(idJornada) }) });
}

describe('role guard: GET /api/jornadas-caja (historial)', () => {
  it('blocks ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await llamarJornadasGET(reqGet('http://localhost/api/jornadas-caja', token));
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await llamarJornadasGET(reqGet('http://localhost/api/jornadas-caja', token));
    expect(res.status).toBe(200);
  });
});

describe('role guard: POST /api/jornadas-caja (abrir)', () => {
  it('blocks ENTRENADOR', async () => {
    // El guard de rol corre antes de leer el body o tocar la base, así que
    // esto nunca llega a crear una jornada (no hace falta verificar que la
    // base quedó limpia).
    const token = await tokenPara(['ENTRENADOR']);
    const res = await jornadasPOST(
      reqBody('http://localhost/api/jornadas-caja', 'POST', token, { saldo_inicial_efectivo: 0 })
    );
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const { id_jornada } = await abrirJornadaDePrueba(tokenRecepcion, 100);
    try {
      expect(id_jornada).toBeDefined();
    } finally {
      await cerrarJornada(id_jornada, tokenRecepcion);
    }
  });
});

describe('role guard: GET /api/jornadas-caja/abierta', () => {
  it('blocks ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await llamarAbiertaGET(reqGet('http://localhost/api/jornadas-caja/abierta', token));
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await llamarAbiertaGET(reqGet('http://localhost/api/jornadas-caja/abierta', token));
    expect(res.status).toBe(200);
  });
});

describe('role guard: PATCH /api/jornadas-caja/[id]/cerrar', () => {
  it('blocks ENTRENADOR', async () => {
    // El guard corre antes de buscar la jornada por id, así que un id
    // inexistente no cambia el resultado y no toca ninguna fila real.
    const token = await tokenPara(['ENTRENADOR']);
    const res = await cerrarPATCH(
      reqBody('http://localhost/api/jornadas-caja/999999/cerrar', 'PATCH', token, {
        efectivo_contado: 0,
      }),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const { id_jornada } = await abrirJornadaDePrueba(tokenRecepcion, 100);

    const res = await cerrarPATCH(
      reqBody(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, 'PATCH', tokenRecepcion, {
        efectivo_contado: 100,
      }),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );
    expect(res.status).toBe(200);
  });
});

describe('role guard: GET /api/movimientos-caja', () => {
  it('blocks ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await llamarMovimientosGET(reqGet('http://localhost/api/movimientos-caja', token));
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await llamarMovimientosGET(reqGet('http://localhost/api/movimientos-caja', token));
    expect(res.status).toBe(200);
  });
});

describe('role guard: POST /api/movimientos-caja', () => {
  it('blocks ENTRENADOR', async () => {
    // El guard corre antes de validar body o jornada abierta, así que esto
    // nunca llega a crear un movimiento.
    const token = await tokenPara(['ENTRENADOR']);
    const res = await movimientosPOST(
      reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
        tipo: 'INGRESO',
        categoria: 'OTROS_INGRESOS',
        monto: 10,
        concepto: 'test prohibido',
      })
    );
    expect(res.status).toBe(403);
  });

  it('allows RECEPCION', async () => {
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const { id_jornada } = await abrirJornadaDePrueba(tokenRecepcion, 100);

    try {
      const res = await movimientosPOST(
        reqBody('http://localhost/api/movimientos-caja', 'POST', tokenRecepcion, {
          tipo: 'INGRESO',
          categoria: 'OTROS_INGRESOS',
          monto: 10,
          concepto: 'test permitido',
        })
      );
      expect(res.status).toBe(201);
    } finally {
      await cerrarJornada(id_jornada, tokenRecepcion);
    }
  });
});

describe('role guard: sin Authorization header', () => {
  it('es rechazado con 401 por el middleware global (proxy.ts)', async () => {
    const req = new NextRequest('http://localhost/api/jornadas-caja', { method: 'GET' });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });
});
