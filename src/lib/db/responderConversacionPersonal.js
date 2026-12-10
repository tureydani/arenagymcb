import { Conversacion, Mensaje } from '@/lib/db/models';
import { enviarMensaje } from '@/lib/telegram/client';

// Respuesta manual de Recepcion/Admin sobre una conversacion que ya tomaron.
// La verificacion estado='ATENDIDA_HUMANO' AND id_personal_atiende=idPersonal
// es solo de autorizacion (no hay transicion de estado que proteger de una
// carrera aqui, a diferencia de tomarConversacion/derivarHumano), asi que un
// findOne normal alcanza.
export async function responderConversacionPersonal({ idConversacion, idPersonal, contenido }) {
  const conversacion = await Conversacion.findOne({
    where: { id_conversacion: idConversacion, estado: 'ATENDIDA_HUMANO', id_personal_atiende: idPersonal },
  });

  if (!conversacion) {
    return { ok: false, motivo: 'no_asignada' };
  }

  const mensaje = await Mensaje.create({
    id_conversacion: idConversacion,
    emisor: 'PERSONAL',
    id_personal: idPersonal,
    contenido,
    entregado: false,
    fecha_hora: new Date(),
  });

  // El mensaje ya quedo guardado antes de intentar el envio: si Telegram
  // falla, lo que importa para la UI es que la respuesta exista (entregado
  // queda en false), no que la funcion lance.
  try {
    await enviarMensaje(conversacion.get('chat_id'), contenido);
    await mensaje.update({ entregado: true });
    await conversacion.update({ fecha_ultimo_mensaje: new Date() });
  } catch {
    // Se deja entregado=false; no se relanza.
  }

  return { ok: true, mensaje };
}

export default responderConversacionPersonal;
