import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { Conversacion, Mensaje } from '@/lib/db/models';
import { POST, nombreDeContacto } from '@/app/api/telegram/webhook/route';
import knowledge from '@/lib/gemini/atencionCliente/config/knowledge.json';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

const TOKEN = 'token-webhook-pruebas';
let tokenOriginal: string | undefined;
let secretoOriginal: string | undefined;

let siguienteChatId = 800000000 + (Date.now() % 1000000);
function nuevoChatId(): number {
  siguienteChatId += 1;
  return siguienteChatId;
}

const chatIdsUsados: number[] = [];

beforeEach(() => {
  tokenOriginal = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  // El webhook solo chequea el secreto si TELEGRAM_WEBHOOK_SECRET está
  // seteado; estas pruebas no lo ejercitan, así que lo sacamos del medio
  // sin depender de lo que tenga .env.local.
  secretoOriginal = process.env.TELEGRAM_WEBHOOK_SECRET;
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
});

afterEach(() => {
  if (tokenOriginal === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = tokenOriginal;
  if (secretoOriginal === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
  else process.env.TELEGRAM_WEBHOOK_SECRET = secretoOriginal;
  vi.unstubAllGlobals();
});

afterAll(async () => {
  // Limpieza manual primero: hay que borrar los `mensajes` (FK NOT NULL a
  // conversaciones) antes de poder borrar las conversaciones que el propio
  // webhook creó directamente (no pasan por el helper de pruebas).
  if (chatIdsUsados.length) {
    const conversaciones = await Conversacion.findAll({ where: { chat_id: chatIdsUsados } });
    const ids = conversaciones.map((c) => c.get('id_conversacion') as number);
    if (ids.length) {
      await Mensaje.destroy({ where: { id_conversacion: ids } });
      await Conversacion.destroy({ where: { id_conversacion: ids } });
    }
  }
  await limpiarConversacionesDePrueba();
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

function buildRequest(body: unknown): Request {
  return new Request('http://localhost/api/telegram/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function buildMensajeUpdate(updateId: number, chatId: number, text: string) {
  return { update_id: updateId, message: { chat: { id: chatId }, text } };
}

function buildCallbackUpdate(
  updateId: number,
  chatId: number,
  data: string,
  callbackId: string,
  messageId = 500
) {
  return {
    update_id: updateId,
    callback_query: { id: callbackId, data, message: { chat: { id: chatId }, message_id: messageId } },
  };
}

async function marcarAvisoAceptado(idConversacion: number): Promise<void> {
  await Conversacion.update(
    { aviso_aceptado_at: new Date(), aviso_version: knowledge.aviso.version },
    { where: { id_conversacion: idConversacion } }
  );
}

describe('nombreDeContacto', () => {
  it('usa first_name + last_name cuando hay ambos', () => {
    expect(nombreDeContacto({ first_name: 'Maria', last_name: 'Fernandez' })).toBe('Maria Fernandez');
  });
  it('usa solo first_name si no hay last_name', () => {
    expect(nombreDeContacto({ first_name: 'Carlos' })).toBe('Carlos');
  });
  it('cae a @username si no hay first_name ni last_name', () => {
    expect(nombreDeContacto({ username: 'carlitos' })).toBe('@carlitos');
  });
  it('devuelve null si no hay nada', () => {
    expect(nombreDeContacto({})).toBeNull();
  });
});

describe('webhook de Telegram - atencion al cliente', () => {
  it('primer mensaje de un chat nuevo crea conversacion IA_ACTIVA, manda el aviso y no llama a Gemini', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const fetchMock = mockFetch();

    const res = await POST(buildRequest(buildMensajeUpdate(1, chatId, 'Hola')));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    // Solo un POST a Telegram (el aviso): si hubiera llamado a procesarMensaje
    // y luego a enviarMensaje, fetch se habría llamado una segunda vez.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    const cuerpo = JSON.parse(opciones.body as string);
    expect(cuerpo.chat_id).toBe(chatId);
    expect(cuerpo.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      `aviso_ok:${knowledge.aviso.version}`
    );

    const conversacion = await Conversacion.findOne({ where: { chat_id: chatId } });
    expect(conversacion).not.toBeNull();
    expect(conversacion!.get('estado')).toBe('IA_ACTIVA');
    expect(conversacion!.get('aviso_aceptado_at')).toBeNull();

    const totalMensajes = await Mensaje.count({
      where: { id_conversacion: conversacion!.get('id_conversacion') as number },
    });
    expect(totalMensajes).toBe(0);
  });

  it('segundo mensaje del mismo chat sin aceptar el aviso lo vuelve a mandar y no llama a Gemini', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const fetchMock = mockFetch();

    await POST(buildRequest(buildMensajeUpdate(1, chatId, 'Hola')));
    fetchMock.mockClear();

    const res = await POST(buildRequest(buildMensajeUpdate(2, chatId, 'Otra vez hola')));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    const cuerpo = JSON.parse(opciones.body as string);
    expect(cuerpo.reply_markup).toBeTruthy();

    const conversaciones = await Conversacion.findAll({ where: { chat_id: chatId } });
    expect(conversaciones.length).toBe(1);
    expect(conversaciones[0].get('aviso_aceptado_at')).toBeNull();
  });

  it('callback_query de aceptacion del aviso marca aviso_aceptado_at/aviso_version, borra el aviso, manda el saludo y responde el callback', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const fetchMock = mockFetch();

    await POST(buildRequest(buildMensajeUpdate(1, chatId, 'Hola')));
    fetchMock.mockClear();

    const res = await POST(
      buildRequest(buildCallbackUpdate(2, chatId, `aviso_ok:${knowledge.aviso.version}`, 'cb-1', 777))
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [urlBorrar, opcionesBorrar] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(urlBorrar).toContain('/deleteMessage');
    expect(JSON.parse(opcionesBorrar.body as string)).toEqual({ chat_id: chatId, message_id: 777 });

    const [urlSaludo, opcionesSaludo] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(urlSaludo).toContain('/sendMessage');
    expect(JSON.parse(opcionesSaludo.body as string)).toEqual({
      chat_id: chatId,
      text: knowledge.aviso.saludo,
    });

    const [urlCallback, opcionesCallback] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect(urlCallback).toContain('/answerCallbackQuery');
    expect(JSON.parse(opcionesCallback.body as string)).toEqual({
      callback_query_id: 'cb-1',
      text: 'Aceptado ✅',
    });

    const conversacion = await Conversacion.findOne({ where: { chat_id: chatId } });
    expect(conversacion!.get('aviso_aceptado_at')).not.toBeNull();
    expect(conversacion!.get('aviso_version')).toBe(knowledge.aviso.version);

    const saludo = await Mensaje.findOne({
      where: { id_conversacion: conversacion!.get('id_conversacion') as number, emisor: 'BOT' },
    });
    expect(saludo).not.toBeNull();
    expect(saludo!.get('contenido')).toBe(knowledge.aviso.saludo);
    expect(saludo!.get('fuente')).toBe('MENU');
    expect(saludo!.get('entregado')).toBe(true);
  });

  it('el saludo tras aceptar el aviso actualiza fecha_ultimo_mensaje de la conversacion', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    mockFetch();

    await POST(buildRequest(buildMensajeUpdate(1, chatId, 'Hola')));
    const conversacionAntes = await Conversacion.findOne({ where: { chat_id: chatId } });
    const fechaAntes = conversacionAntes!.get('fecha_ultimo_mensaje') as Date;

    await new Promise((resolve) => setTimeout(resolve, 5));

    await POST(
      buildRequest(buildCallbackUpdate(2, chatId, `aviso_ok:${knowledge.aviso.version}`, 'cb-3', 779))
    );

    const conversacionDespues = await Conversacion.findOne({ where: { chat_id: chatId } });
    const fechaDespues = conversacionDespues!.get('fecha_ultimo_mensaje') as Date;
    expect(fechaDespues.getTime()).toBeGreaterThan(fechaAntes.getTime());
  });

  it('callback_query de aceptacion sigue aceptando el aviso aunque falle el borrado del mensaje', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    await POST(buildRequest(buildMensajeUpdate(1, chatId, 'Hola')));

    let llamada = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      llamada += 1;
      if (typeof url === 'string' && url.includes('/deleteMessage')) {
        return { ok: false, status: 400, text: async () => 'mensaje no encontrado' };
      }
      return { ok: true, status: 200, text: async () => '' };
    }));

    const res = await POST(
      buildRequest(buildCallbackUpdate(2, chatId, `aviso_ok:${knowledge.aviso.version}`, 'cb-2', 778))
    );

    expect(res.status).toBe(200);
    expect(llamada).toBe(3);

    const conversacion = await Conversacion.findOne({ where: { chat_id: chatId } });
    expect(conversacion!.get('aviso_aceptado_at')).not.toBeNull();
  });

  it('mensaje publico tras aceptar el aviso crea Mensaje CLIENTE y BOT, llama a Gemini y a enviarMensaje', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
    const idConversacion = conversacion.get('id_conversacion') as number;
    await marcarAvisoAceptado(idConversacion);
    const fetchMock = mockFetch();

    const res = await POST(buildRequest(buildMensajeUpdate(10, chatId, '¿qué planes tienen?')));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    const cuerpo = JSON.parse(opciones.body as string);
    expect(cuerpo.chat_id).toBe(chatId);
    expect(typeof cuerpo.text).toBe('string');

    const mensajes = await Mensaje.findAll({
      where: { id_conversacion: idConversacion },
      order: [['fecha_hora', 'ASC']],
    });
    expect(mensajes.length).toBe(2);
    expect(mensajes[0].get('emisor')).toBe('CLIENTE');
    expect(mensajes[0].get('contenido')).toBe('¿qué planes tienen?');
    expect(mensajes[1].get('emisor')).toBe('BOT');
    expect(mensajes[1].get('fuente')).toBe('IA');
    expect(mensajes[1].get('tiempo_respuesta_ms')).not.toBeNull();
    expect(mensajes[1].get('entregado')).toBe(true);
  });

  it('un update_id repetido no crea un segundo Mensaje CLIENTE', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
    const idConversacion = conversacion.get('id_conversacion') as number;
    await marcarAvisoAceptado(idConversacion);
    mockFetch();

    await POST(buildRequest(buildMensajeUpdate(20, chatId, 'Hola de nuevo')));
    const totalPrimero = await Mensaje.count({
      where: { id_conversacion: idConversacion, emisor: 'CLIENTE' },
    });

    await POST(buildRequest(buildMensajeUpdate(20, chatId, 'Hola de nuevo')));
    const totalSegundo = await Mensaje.count({
      where: { id_conversacion: idConversacion, emisor: 'CLIENTE' },
    });

    expect(totalPrimero).toBe(1);
    expect(totalSegundo).toBe(1);
  });

  it('mensaje personal deriva la conversacion a PENDIENTE_RECEPCION y avisa al cliente', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
    const idConversacion = conversacion.get('id_conversacion') as number;
    await marcarAvisoAceptado(idConversacion);
    const fetchMock = mockFetch();

    const res = await POST(
      buildRequest(buildMensajeUpdate(30, chatId, '¿cuánto me falta de mi membresía?'))
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('mensaje sobre una conversacion ATENDIDA_HUMANO (o PENDIENTE_RECEPCION) se guarda pero no llama a Gemini ni a enviarMensaje', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      chatId,
      idPersonalAtiende: 2,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;
    await marcarAvisoAceptado(idConversacion);
    const fetchMock = mockFetch();

    const res = await POST(buildRequest(buildMensajeUpdate(40, chatId, 'Hola, sigo aqui')));

    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();

    const mensajes = await Mensaje.findAll({ where: { id_conversacion: idConversacion } });
    expect(mensajes.length).toBe(1);
    expect(mensajes[0].get('emisor')).toBe('CLIENTE');

    const sinCambios = await Conversacion.findByPk(idConversacion);
    expect(sinCambios!.get('estado')).toBe('ATENDIDA_HUMANO');
  });

  it('si enviarMensaje falla, el Mensaje BOT queda entregado=false y el endpoint responde 200 { ok: true }', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
    const idConversacion = conversacion.get('id_conversacion') as number;
    await marcarAvisoAceptado(idConversacion);
    mockFetch(false, 500);

    const res = await POST(buildRequest(buildMensajeUpdate(50, chatId, 'Hola')));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const mensajeBot = await Mensaje.findOne({
      where: { id_conversacion: idConversacion, emisor: 'BOT' },
    });
    expect(mensajeBot).not.toBeNull();
    expect(mensajeBot!.get('entregado')).toBe(false);
  });

  it('el primer mensaje de un chat nuevo guarda nombre_contacto aunque el aviso no se haya aceptado', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    mockFetch();

    await POST(buildRequest({
      update_id: 1,
      message: { chat: { id: chatId, first_name: 'Maria', last_name: 'Fernandez' }, text: 'Hola' },
    }));

    const conversacion = await Conversacion.findOne({ where: { chat_id: chatId } });
    expect(conversacion!.get('nombre_contacto')).toBe('Maria Fernandez');
  });

  it('un mensaje posterior actualiza nombre_contacto si el nombre de Telegram cambio', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA', chatId });
    await marcarAvisoAceptado(conversacion.get('id_conversacion') as number);
    mockFetch();

    await POST(buildRequest({
      update_id: 99,
      message: { chat: { id: chatId, first_name: 'Maria Actualizada' }, text: 'Hola otra vez' },
    }));

    const actualizada = await Conversacion.findOne({ where: { chat_id: chatId } });
    expect(actualizada!.get('nombre_contacto')).toBe('Maria Actualizada');
  });

  it('mensaje de un chat cuya unica conversacion previa esta CERRADA crea una nueva (aviso no aceptado) y vuelve a mandar el aviso', async () => {
    const chatId = nuevoChatId();
    chatIdsUsados.push(chatId);
    await crearConversacionDePrueba({ estado: 'CERRADA', chatId });
    const fetchMock = mockFetch();

    const res = await POST(buildRequest(buildMensajeUpdate(60, chatId, 'Hola otra vez')));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    const cuerpo = JSON.parse(opciones.body as string);
    expect(cuerpo.reply_markup).toBeTruthy();

    const conversaciones = await Conversacion.findAll({
      where: { chat_id: chatId },
      order: [['id_conversacion', 'ASC']],
    });
    expect(conversaciones.length).toBe(2);
    expect(conversaciones[0].get('estado')).toBe('CERRADA');
    const nueva = conversaciones[1];
    expect(nueva.get('estado')).toBe('IA_ACTIVA');
    expect(nueva.get('aviso_aceptado_at')).toBeNull();
  });
});
