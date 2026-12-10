import { describe, it, expect, afterAll } from 'vitest';
import { GET as listarGET } from '@/app/api/atencion-cliente/route';
import { POST as tomarPOST } from '@/app/api/atencion-cliente/[id]/tomar/route';
import { POST as devolverIaPOST } from '@/app/api/atencion-cliente/[id]/devolver-ia/route';
import { POST as cerrarPOST } from '@/app/api/atencion-cliente/[id]/cerrar/route';
import { tokenPara } from './helpers/auth';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

const ID_ADMIN = 2;
const ID_RECEPCION = 3;

afterAll(async () => {
  await limpiarConversacionesDePrueba();
});

function reqGet(url: string, token?: string) {
  return new Request(url, token ? { headers: { authorization: `Bearer ${token}` } } : undefined);
}

function reqPost(url: string, token: string) {
  return new Request(url, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
}

describe('GET /api/atencion-cliente', () => {
  it('403 sin token', async () => {
    const res = await listarGET(reqGet('http://localhost/api/atencion-cliente'));
    expect(res.status).toBe(403);
  });

  it('403 para ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await listarGET(reqGet('http://localhost/api/atencion-cliente', token));
    expect(res.status).toBe(403);
  });

  it('200 con ?estado=PENDIENTE_RECEPCION para RECEPCION, solo trae esas', async () => {
    const pendiente = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    const idPendiente = pendiente.get('id_conversacion') as number;
    const otra = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idOtra = otra.get('id_conversacion') as number;
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);

    const res = await listarGET(
      reqGet('http://localhost/api/atencion-cliente?estado=PENDIENTE_RECEPCION', token)
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.data.every((c: { estado: string }) => c.estado === 'PENDIENTE_RECEPCION')
    ).toBe(true);
    expect(
      body.data.some((c: { id_conversacion: number }) => c.id_conversacion === idPendiente)
    ).toBe(true);
    expect(
      body.data.some((c: { id_conversacion: number }) => c.id_conversacion === idOtra)
    ).toBe(false);
  });
});

describe('POST /api/atencion-cliente/[id]/tomar', () => {
  it('la primera llamada da 200, la segunda (con otro RECEPCION) da 409', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const token1 = await tokenPara(['RECEPCION'], ID_ADMIN);
    const token2 = await tokenPara(['RECEPCION'], ID_RECEPCION);

    const res1 = await tomarPOST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/tomar`, token1),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.id_personal_atiende).toBe(ID_ADMIN);
    expect(body1.estado).toBe('ATENDIDA_HUMANO');

    const res2 = await tomarPOST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/tomar`, token2),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );
    expect(res2.status).toBe(409);
    const body2 = await res2.json();
    expect(body2.error).toBe('Ya fue tomada por otro miembro del personal');
  });
});

describe('POST /api/atencion-cliente/[id]/devolver-ia', () => {
  it('409 para quien no tomo la conversacion; 200 para quien si, y queda IA_ACTIVA', async () => {
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      idPersonalAtiende: ID_ADMIN,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const tokenOtro = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const tokenPropio = await tokenPara(['RECEPCION'], ID_ADMIN);

    const resOtro = await devolverIaPOST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/devolver-ia`, tokenOtro),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );
    expect(resOtro.status).toBe(409);
    const bodyOtro = await resOtro.json();
    expect(bodyOtro.error).toBe('No esta asignada a este usuario');

    const resPropio = await devolverIaPOST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/devolver-ia`, tokenPropio),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );
    expect(resPropio.status).toBe(200);
    const bodyPropio = await resPropio.json();
    expect(bodyPropio.estado).toBe('IA_ACTIVA');
  });
});

describe('POST /api/atencion-cliente/[id]/cerrar', () => {
  it('200 para quien tomo la conversacion, y queda CERRADA', async () => {
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      idPersonalAtiende: ID_ADMIN,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const token = await tokenPara(['RECEPCION'], ID_ADMIN);

    const res = await cerrarPOST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/cerrar`, token),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.estado).toBe('CERRADA');
  });
});
