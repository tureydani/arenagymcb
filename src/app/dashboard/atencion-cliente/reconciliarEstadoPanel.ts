import type { FilaConversacion, PersonalAtiende } from './tipos';

function mismoAsignado(a: PersonalAtiende | null, b: PersonalAtiende | null): boolean {
  return (a?.id_personal ?? null) === (b?.id_personal ?? null);
}

// Reconcilia la conversacion abierta en el panel con lo que el poll mas
// reciente dice que es verdad ahora. Nunca cierra el panel solo: devuelve
// un aviso para que la UI lo muestre y deshabilite las acciones que ya no
// correspondan, dejando que el usuario decida cuando salir.
//
// El aviso solo debe aparecer cuando algo cambio de verdad entre anterior
// y fresca (estado o quien atiende): comparar unicamente contra fresca
// hacia un estado "siempre avisa", por ejemplo repitiendo "fue cerrada"
// en cada poll de una conversacion que ya estaba cerrada cuando se abrio.
export function reconciliarEstadoPanel(
  anterior: FilaConversacion,
  fresca: FilaConversacion | null,
  idPersonalPropio: number
): { fila: FilaConversacion; aviso: string | null } {
  if (fresca === null) {
    return { fila: anterior, aviso: 'Esta conversación ya no está disponible.' };
  }

  const sinCambioDeEstado =
    fresca.estado === anterior.estado && mismoAsignado(anterior.personalAtiende, fresca.personalAtiende);
  if (sinCambioDeEstado) {
    return { fila: fresca, aviso: null };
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
