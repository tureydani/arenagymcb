import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { Mensaje } from '@/lib/db/models';
import { listarMensajesConversacion } from '@/lib/db/listarMensajesConversacion';
import { responderConversacionPersonal } from '@/lib/db/responderConversacionPersonal';
import { GET, POST } from '@/app/api/atencion-cliente/[id]/mensajes/route';
import { tokenPara } from './helpers/auth';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

const ID_ADMIN = 2;
const ID_RECEPCION = 3;

const idsMensajesCreados: number[] = [];
let tokenTelegramOriginal: string | undefined;

beforeEach(() => {
  tokenTelegramOriginal = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = 'token-responder-pruebas';
});

function mockFetch(ok = true, status = 200) {
  const fetchMock = vi.fn(async () => ({
    ok,
    status,
    text: async () => 'detalle del error',
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  if (tokenTelegramOriginal === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = tokenTelegramOriginal;
});

afterAll(async () => {
  if (idsMensajesCreados.length) {
    await Mensaje.destroy({ where: { id_mensaje: idsMensajesCreados } });
  }
  await limpiarConversacionesDePrueba();
});

function registrarMensaje(mensaje: { id_mensaje: number }) {
  idsMensajesCreados.push(mensaje.id_mensaje);
}

function reqPost(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('listarMensajesConversacion', () => {
  it('devuelve los mensajes de una conversacion en orden cronologico', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const m1 = await Mensaje.create({
      id_conversacion: idConversacion,
      emisor: 'CLIENTE',
      contenido: 'primero',
      entregado: true,
      fecha_hora: new Date(Date.now() - 1000),
    });
    const m2 = await Mensaje.create({
      id_conversacion: idConversacion,
      emisor: 'PERSONAL',
      id_personal: ID_ADMIN,
      contenido: 'segundo',
      entregado: true,
      fecha_hora: new Date(),
    });
    registrarMensaje(m1.toJSON() as { id_mensaje: number });
    registrarMensaje(m2.toJSON() as { id_mensaje: number });

    const resultado = await listarMensajesConversacion(idConversacion);

    expect(resultado.length).toBe(2);
    expect(resultado[0].get('contenido')).toBe('primero');
    expect(resultado[1].get('contenido')).toBe('segundo');
  });
});

describe('responderConversacionPersonal', () => {
  it('sobre una conversacion ATENDIDA_HUMANO propia crea el mensaje, llama a enviarMensaje y marca entregado=true', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const fetchMock = mockFetch();

    const resultado = await responderConversacionPersonal({
      idConversacion,
      idPersonal: ID_ADMIN,
      contenido: 'hola, en que te ayudo',
    });

    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      registrarMensaje(resultado.mensaje.toJSON() as { id_mensaje: number });
      expect(resultado.mensaje.get('emisor')).toBe('PERSONAL');
      expect(resultado.mensaje.get('entregado')).toBe(true);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    expect(JSON.parse(opciones.body as string).chat_id).toBe(conversacion.get('chat_id'));
  });

  it('con idPersonal distinto al id_personal_atiende devuelve { ok:false, motivo:no_asignada } y no crea ningun mensaje', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const fetchMock = mockFetch();

    const resultado = await responderConversacionPersonal({
      idConversacion,
      idPersonal: ID_RECEPCION,
      contenido: 'no deberia poder',
    });

    expect(resultado).toEqual({ ok: false, motivo: 'no_asignada' });
    expect(fetchMock).not.toHaveBeenCalled();

    const total = await Mensaje.count({ where: { id_conversacion: idConversacion } });
    expect(total).toBe(0);
  });

  it('cuando enviarMensaje lanza, el mensaje queda creado con entregado=false y la funcion no lanza', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;
    mockFetch(false, 500);

    const resultado = await responderConversacionPersonal({
      idConversacion,
      idPersonal: ID_ADMIN,
      contenido: 'esto no llega',
    });

    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      registrarMensaje(resultado.mensaje.toJSON() as { id_mensaje: number });
      expect(resultado.mensaje.get('entregado')).toBe(false);
    }
  });
});

describe('POST /api/atencion-cliente/[id]/mensajes', () => {
  it('403 para ENTRENADOR', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const token = await tokenPara(['ENTRENADOR']);

    const res = await POST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/mensajes`, token, { contenido: 'hola' }),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );

    expect(res.status).toBe(403);
  });

  it('409 para RECEPCION que no tomo la conversacion', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_ADMIN });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    mockFetch();

    const res = await POST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/mensajes`, token, { contenido: 'hola' }),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('La conversacion no esta asignada a este usuario');
  });

  it('201 para el RECEPCION que si tomo la conversacion, y GET despues la lista con ese mensaje', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO', idPersonalAtiende: ID_RECEPCION });
    const idConversacion = conversacion.get('id_conversacion') as number;
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    mockFetch();

    const resPost = await POST(
      reqPost(`http://localhost/api/atencion-cliente/${idConversacion}/mensajes`, token, { contenido: 'ya te ayudo' }),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );

    expect(resPost.status).toBe(201);
    const creado = await resPost.json();
    registrarMensaje(creado as { id_mensaje: number });
    expect(creado.contenido).toBe('ya te ayudo');

    const resGet = await GET(
      reqGet(`http://localhost/api/atencion-cliente/${idConversacion}/mensajes`, token),
      { params: Promise.resolve({ id: String(idConversacion) }) }
    );

    expect(resGet.status).toBe(200);
    const body = await resGet.json();
    expect(body.data.some((m: { contenido: string }) => m.contenido === 'ya te ayudo')).toBe(true);
  });
});
