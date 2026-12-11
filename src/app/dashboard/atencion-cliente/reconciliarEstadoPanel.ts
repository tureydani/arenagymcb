import type { FilaConversacion } from './tipos';

// Reconcilia la conversacion abierta en el panel con lo que el poll mas
// reciente dice que es verdad ahora. Nunca cierra el panel solo: devuelve
// un aviso para que la UI lo muestre y deshabilite las acciones que ya no
// correspondan, dejando que el usuario decida cuando salir.
export function reconciliarEstadoPanel(
  anterior: FilaConversacion,
  fresca: FilaConversacion | null,
  idPersonalPropio: number
): { fila: FilaConversacion; aviso: string | null } {
  if (fresca === null) {
    return { fila: anterior, aviso: 'Esta conversación ya no está disponible.' };
  }

  if (fresca.estado === 'CERRADA') {
    return { fila: fresca, aviso: 'Esta conversación fue cerrada.' };
  }

  if (fresca.estado === 'ATENDIDA_HUMANO' && fresca.personalAtiende?.id_personal !== idPersonalPropio) {
    const { nombre, apellido } = fresca.personalAtiende as NonNullable<typeof fresca.personalAtiende>;
    return { fila: fresca, aviso: `Esta conversación ahora la atiende ${nombre} ${apellido}.` };
  }

  if (fresca.estado === 'IA_ACTIVA') {
    return { fila: fresca, aviso: 'Esta conversación volvió a la IA.' };
  }

  return { fila: fresca, aviso: null };
}

export default reconciliarEstadoPanel;
