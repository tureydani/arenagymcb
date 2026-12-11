import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { enviarMensaje, enviarAviso, responderCallback } from '@/lib/telegram/client';

const TOKEN = 'token-de-prueba';
const BASE = `https://api.telegram.org/bot${TOKEN}`;

let tokenOriginal: string | undefined;

beforeEach(() => {
  tokenOriginal = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
});

afterEach(() => {
  if (tokenOriginal === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = tokenOriginal;
  vi.unstubAllGlobals();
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

describe('enviarMensaje', () => {
  it('hace POST a sendMessage con chat_id y text', async () => {
    const fetchMock = mockFetch();

    await enviarMensaje(12345, 'Hola');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/sendMessage`);
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(opciones.body as string)).toEqual({ chat_id: 12345, text: 'Hola' });
  });

  it('lanza si fetch responde ok: false', async () => {
    mockFetch(false, 400);

    await expect(enviarMensaje(12345, 'Hola')).rejects.toThrow(
      'Telegram sendMessage falló (400): detalle del error'
    );
  });

  it('lanza si falta TELEGRAM_BOT_TOKEN', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    mockFetch();

    await expect(enviarMensaje(12345, 'Hola')).rejects.toThrow(
      'Falta la variable de entorno TELEGRAM_BOT_TOKEN'
    );
  });
});

describe('enviarAviso', () => {
  it('envía el texto con inline_keyboard y callback_data exacto', async () => {
    const fetchMock = mockFetch();

    await enviarAviso(12345, 'Aviso de privacidad', 'v2');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/sendMessage`);
    expect(opciones.method).toBe('POST');
    expect(JSON.parse(opciones.body as string)).toEqual({
      chat_id: 12345,
      text: 'Aviso de privacidad',
      reply_markup: {
        inline_keyboard: [[{ text: 'Acepto', callback_data: 'aviso_ok:v2' }]],
      },
    });
  });

  it('lanza si falta TELEGRAM_BOT_TOKEN', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    mockFetch();

    await expect(enviarAviso(12345, 'Aviso', 'v1')).rejects.toThrow(
      'Falta la variable de entorno TELEGRAM_BOT_TOKEN'
    );
  });
});

describe('responderCallback', () => {
  it('hace POST a answerCallbackQuery con el callback_query_id', async () => {
    const fetchMock = mockFetch();

    await responderCallback('cb-987');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/answerCallbackQuery`);
    expect(opciones.method).toBe('POST');
    expect(JSON.parse(opciones.body as string)).toEqual({ callback_query_id: 'cb-987' });
  });

  it('con texto, lo manda como aviso emergente (text) ademas del callback_query_id', async () => {
    const fetchMock = mockFetch();

    await responderCallback('cb-987', 'Aceptado ✅');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, opciones] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({
      callback_query_id: 'cb-987',
      text: 'Aceptado ✅',
    });
  });

  it('lanza si falta TELEGRAM_BOT_TOKEN', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    mockFetch();

    await expect(responderCallback('cb-987')).rejects.toThrow(
      'Falta la variable de entorno TELEGRAM_BOT_TOKEN'
    );
  });
});
