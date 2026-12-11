function getBaseUrl() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error('Falta la variable de entorno TELEGRAM_BOT_TOKEN');
  }
  return `https://api.telegram.org/bot${token}`;
}

async function enviarMensaje(chatId, texto) {
  const res = await fetch(`${getBaseUrl()}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: texto })
  });

  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Telegram sendMessage falló (${res.status}): ${detalle}`);
  }
}

async function enviarAviso(chatId, texto, version) {
  const res = await fetch(`${getBaseUrl()}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: texto,
      reply_markup: {
        inline_keyboard: [[{ text: 'Acepto', callback_data: `aviso_ok:${version}` }]]
      }
    })
  });

  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Telegram sendMessage falló (${res.status}): ${detalle}`);
  }
}

// `texto`, si se pasa, aparece como un aviso emergente arriba del chat que
// Telegram hace desaparecer solo en unos segundos; no deja ningun mensaje
// en el historial.
async function responderCallback(callbackQueryId, texto) {
  const res = await fetch(`${getBaseUrl()}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      ...(texto ? { text: texto } : {}),
    })
  });

  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Telegram answerCallbackQuery falló (${res.status}): ${detalle}`);
  }
}

async function eliminarMensaje(chatId, messageId) {
  const res = await fetch(`${getBaseUrl()}/deleteMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId })
  });

  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Telegram deleteMessage falló (${res.status}): ${detalle}`);
  }
}

export { enviarMensaje, enviarAviso, responderCallback, eliminarMensaje };
