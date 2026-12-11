import type { FilaConversacion } from './tipos';

export function filtrarConversaciones(
  filas: FilaConversacion[],
  texto: string
): FilaConversacion[] {
  const textoBuscado = texto.trim().toLowerCase();
  if (!textoBuscado) return filas;

  return filas.filter((fila) => {
    const nombre = fila.nombre_contacto?.toLowerCase() ?? '';
    const chatId = String(fila.chat_id).toLowerCase();
    return nombre.includes(textoBuscado) || chatId.includes(textoBuscado);
  });
}

export default filtrarConversaciones;
