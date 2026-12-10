import { Conversacion } from '@/lib/db/models';

const idsCreados: number[] = [];

export async function crearConversacionDePrueba(
  opts: { estado?: string; chatId?: number; idPersonalAtiende?: number } = {}
): Promise<Conversacion> {
  const chatId = opts.chatId ?? 900000000 + (Date.now() % 1000000);
  const estado = opts.estado ?? 'IA_ACTIVA';

  // Las columnas y guards estan ligadas al estado por los constraints de
  // la migracion 2026-12-10-atencion-cliente-estados.sql: cada estado
  // exige que sus columnas de soporte estén (o no) seteadas.
  const datos: Record<string, unknown> = {
    canal: 'TELEGRAM',
    chat_id: chatId,
    estado,
    id_personal_atiende: opts.idPersonalAtiende ?? null,
  };

  if (estado === 'PENDIENTE_RECEPCION') {
    datos.fecha_derivacion = new Date();
    datos.id_personal_atiende = null;
  }

  if (estado === 'ATENDIDA_HUMANO') {
    datos.id_personal_atiende = opts.idPersonalAtiende ?? 2;
    datos.fecha_toma = new Date();
  }

  if (estado === 'CERRADA') {
    datos.fecha_cierre = new Date();
  }

  const conversacion = await Conversacion.create(datos);
  idsCreados.push(conversacion.get('id_conversacion') as number);
  return conversacion;
}

export async function limpiarConversacionesDePrueba(): Promise<void> {
  if (idsCreados.length === 0) return;
  await Conversacion.destroy({ where: { id_conversacion: idsCreados } });
  idsCreados.length = 0;
}
