import { NextResponse } from 'next/server';
import { Op } from 'sequelize';
import { Conversacion, Mensaje } from '@/lib/db/models';
import { enviarMensaje, enviarAviso, responderCallback, eliminarMensaje } from '@/lib/telegram/client';
import { procesarMensaje } from '@/lib/gemini/atencionCliente/agent';
import { derivarHumano } from '@/lib/gemini/atencionCliente/tools/humano';
import knowledge from '@/lib/gemini/atencionCliente/config/knowledge.json';

// Una pregunta que requiere una herramienta (p. ej. precios) puede implicar
// mas de una llamada a Gemini (function calling, hasta
// MAX_PASOS_FUNCTION_CALLING pasos en agent.js) y cada llamada ha tardado
// 29-34s en pruebas reales; el limite por defecto de la funcion no alcanza.
export const maxDuration = 60;

const CANAL = 'TELEGRAM';
const HISTORIAL_MAX_MENSAJES = 20;

// Nombre para mostrar en la bandeja de recepcion: first_name + last_name
// de Telegram, o @username de respaldo si no hay nombre. null si no hay
// nada de eso (chat sin esos campos).
export function nombreDeContacto(chat) {
  const nombre = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
  return nombre || (chat.username ? `@${chat.username}` : null);
}

// Busca la conversacion ABIERTA (estado <> 'CERRADA') de este chat, o crea
// una nueva en IA_ACTIVA sin aviso aceptado. El indice unico parcial
// uq_conv_abierta permite esto: un chat con su unica conversacion previa
// CERRADA no cuenta para la unicidad, asi que una nueva fila no choca.
//
// Se recibe `chat` (no solo el id) para mantener nombre_contacto al dia:
// se escribe aqui, antes del gate del aviso, para que recepcion vea el
// nombre desde el primer mensaje aunque el contacto todavia no acepte el
// aviso inicial.
async function obtenerOCrearConversacion(chatId, chat) {
  let conversacion = await Conversacion.findOne({
    where: { canal: CANAL, chat_id: chatId, estado: { [Op.ne]: 'CERRADA' } },
  });

  const nombreContacto = nombreDeContacto(chat);

  if (!conversacion) {
    conversacion = await Conversacion.create({
      canal: CANAL,
      chat_id: chatId,
      estado: 'IA_ACTIVA',
      fecha_inicio: new Date(),
      fecha_ultimo_mensaje: new Date(),
      nombre_contacto: nombreContacto,
    });
  } else if (nombreContacto && conversacion.get('nombre_contacto') !== nombreContacto) {
    await conversacion.update({ nombre_contacto: nombreContacto });
  }

  return conversacion;
}

// Historial para el agente: mas antiguos primero, sin incluir el mensaje
// que esta siendo procesado en este request (ese se pasa aparte).
async function obtenerHistorial(idConversacion) {
  const mensajes = await Mensaje.findAll({
    where: { id_conversacion: idConversacion },
    order: [['fecha_hora', 'DESC']],
    limit: HISTORIAL_MAX_MENSAJES,
  });

  return mensajes
    .reverse()
    .map((m) => ({ emisor: m.get('emisor'), contenido: m.get('contenido') }));
}

// callback_query del boton "Acepto" del aviso: marca aviso_aceptado_at /
// aviso_version en la conversacion abierta de ese chat (si existe) y
// siempre responde el callback_query para que Telegram no deje el boton
// "cargando" en el cliente, incluso si no hay conversacion que actualizar.
async function manejarCallbackQuery(callbackQuery) {
  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;
  const data = callbackQuery.data || '';
  let textoPopup;

  if (chatId != null && data.startsWith('aviso_ok:')) {
    const version = data.slice('aviso_ok:'.length);
    const conversacion = await Conversacion.findOne({
      where: { canal: CANAL, chat_id: chatId, estado: { [Op.ne]: 'CERRADA' } },
    });

    if (conversacion) {
      await conversacion.update({ aviso_aceptado_at: new Date(), aviso_version: version });
      textoPopup = 'Aceptado ✅';

      // Mejor esfuerzo: si el aviso ya no existe o Telegram no deja
      // borrarlo, seguimos igual con el saludo.
      if (messageId != null) {
        try {
          await eliminarMensaje(chatId, messageId);
        } catch (error) {
          console.error('[telegram/webhook] error borrando el aviso:', error);
        }
      }

      const mensajeSaludo = await Mensaje.create({
        id_conversacion: conversacion.get('id_conversacion'),
        emisor: 'BOT',
        contenido: knowledge.aviso.saludo,
        fuente: 'MENU',
        entregado: false,
        fecha_hora: new Date(),
      });

      try {
        await enviarMensaje(chatId, knowledge.aviso.saludo);
        await mensajeSaludo.update({ entregado: true });
      } catch (error) {
        console.error('[telegram/webhook] error enviando el saludo:', error);
      }

      await conversacion.update({ fecha_ultimo_mensaje: new Date() });
    }
  }

  await responderCallback(callbackQuery.id, textoPopup);
}

async function manejarMensaje(updateId, message) {
  const texto = message.text;
  // Ignoramos updates sin texto (fotos, stickers, ediciones, etc.).
  if (typeof texto !== 'string') return;

  const chatId = message.chat.id;

  // Dedup: Telegram puede reintentar la entrega del mismo update.
  if (updateId != null) {
    const existente = await Mensaje.findOne({ where: { telegram_update_id: updateId } });
    if (existente) return;
  }

  const conversacion = await obtenerOCrearConversacion(chatId, message.chat);
  const idConversacion = conversacion.get('id_conversacion');

  // Gate del aviso: mientras no se acepte, se reenvia el aviso y no se
  // llama a Gemini ni se guarda el mensaje del cliente.
  if (!conversacion.get('aviso_aceptado_at')) {
    await enviarAviso(chatId, knowledge.aviso.texto, knowledge.aviso.version);
    return;
  }

  const historial = await obtenerHistorial(idConversacion);

  const mensajeCliente = await Mensaje.create({
    id_conversacion: idConversacion,
    emisor: 'CLIENTE',
    contenido: texto,
    telegram_update_id: updateId ?? null,
    fecha_hora: new Date(),
  });

  // Re-chequeo justo antes de llamar a Gemini: el estado puede haber
  // cambiado (p. ej. recepcion tomo la conversacion) entre que se leyo
  // arriba y este punto.
  const antesDeGemini = await Conversacion.findByPk(idConversacion);
  if (antesDeGemini.get('estado') !== 'IA_ACTIVA') return;

  let resultado;
  try {
    resultado = await procesarMensaje({ idConversacion, historial, mensaje: texto });
  } catch (error) {
    // Si Gemini (o la herramienta) lanza, derivamos a humano con el mismo
    // mecanismo atomico de derivarHumano (Task 5): si la conversacion ya
    // habia cambiado de estado por otro camino, esto simplemente no hace
    // nada. agent.js ya reintenta los 503/429 transitorios, asi que si
    // llega aqui es porque se agotaron los reintentos o fue otro tipo de
    // error; avisamos al cliente en vez de dejarlo en silencio total.
    console.error('[telegram/webhook] [build-marker-v3] error en procesarMensaje:', error.message, error);
    const derivado = await derivarHumano(idConversacion, 'error_ia');
    if (derivado) {
      const mensajeError = 'Tuvimos un problema tecnico respondiendo de forma automatica. En breve te atiende alguien de nuestro equipo. 🙏';
      const mensajeBot = await Mensaje.create({
        id_conversacion: idConversacion,
        emisor: 'BOT',
        contenido: mensajeError,
        fuente: 'IA',
        entregado: false,
        fecha_hora: new Date(),
      });
      try {
        await enviarMensaje(chatId, mensajeError);
        await mensajeBot.update({ entregado: true });
      } catch (errorEnvio) {
        console.error('[telegram/webhook] error enviando aviso de error a Telegram:', errorEnvio);
      }
    }
    return;
  }

  const { respuesta, derivadoHumano } = resultado;

  // Re-chequeo justo antes de mandar la respuesta. Si este mismo llamado a
  // Gemini derivo la conversacion (derivadoHumano === true), ese cambio de
  // estado es el resultado esperado de esta respuesta, no una carrera: se
  // sigue mandando el aviso de derivacion. Si no hubo derivacion en este
  // llamado, nos aseguramos de que el estado siga siendo IA_ACTIVA antes
  // de responder (pudo haber cambiado mientras esperabamos a Gemini).
  if (!derivadoHumano) {
    const antesDeResponder = await Conversacion.findByPk(idConversacion);
    if (antesDeResponder.get('estado') !== 'IA_ACTIVA') return;
  }

  const fechaCliente = mensajeCliente.get('fecha_hora');
  const tiempoRespuestaMs = Date.now() - new Date(fechaCliente).getTime();

  // mensajes.entregado se inserta en FALSE para BOT y solo pasa a TRUE si
  // enviarMensaje tiene exito. Si falla, se loguea y se queda en FALSE,
  // sin reintento automatico; el endpoint responde igual { ok: true }.
  const mensajeBot = await Mensaje.create({
    id_conversacion: idConversacion,
    emisor: 'BOT',
    contenido: respuesta,
    fuente: 'IA',
    entregado: false,
    tiempo_respuesta_ms: tiempoRespuestaMs,
    fecha_hora: new Date(),
  });

  try {
    await enviarMensaje(chatId, respuesta);
    await mensajeBot.update({ entregado: true });
  } catch (error) {
    console.error('[telegram/webhook] error enviando mensaje a Telegram:', error);
  }

  await conversacion.update({ fecha_ultimo_mensaje: new Date() });
}

export async function POST(request) {
  const secretoEsperado = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secretoEsperado) {
    const secretoRecibido = request.headers.get('x-telegram-bot-api-secret-token');
    if (secretoRecibido !== secretoEsperado) {
      return NextResponse.json({ error: 'secreto inválido' }, { status: 401 });
    }
  }

  let update;
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  try {
    if (update.callback_query) {
      await manejarCallbackQuery(update.callback_query);
    } else if (update.message) {
      await manejarMensaje(update.update_id, update.message);
    }
  } catch (error) {
    // Red de seguridad: Telegram siempre debe recibir { ok: true } salvo el
    // 401 de secreto invalido, aunque algo inesperado haya fallado. El
    // catch especifico de procesarMensaje (con derivacion a humano) ya
    // maneja el caso esperado dentro de manejarMensaje.
    console.error('[telegram/webhook] error inesperado:', error);
  }

  return NextResponse.json({ ok: true });
}
