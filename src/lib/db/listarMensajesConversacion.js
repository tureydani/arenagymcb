import { Mensaje } from '@/lib/db/models';

// Lista los mensajes de una conversacion en orden cronologico, para la
// vista de Recepcion donde se lee el historial y se responde manualmente.
export async function listarMensajesConversacion(idConversacion) {
  const mensajes = await Mensaje.findAll({
    where: { id_conversacion: idConversacion },
    order: [['fecha_hora', 'ASC']],
  });
  return mensajes;
}

export default listarMensajesConversacion;
