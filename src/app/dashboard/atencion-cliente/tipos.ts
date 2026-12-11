export type PersonalAtiende = { id_personal: number; nombre: string; apellido: string };
export type UltimoMensaje = { emisor: 'CLIENTE' | 'BOT' | 'PERSONAL'; contenido: string };
export type FilaConversacion = {
  id_conversacion: number;
  canal: string;
  chat_id: string | number;
  estado: string;
  nombre_contacto: string | null;
  fecha_ultimo_mensaje: string | null;
  fecha_derivacion: string | null;
  personalAtiende: PersonalAtiende | null;
  ultimo_mensaje: UltimoMensaje | null;
};
export type Conteos = { PENDIENTE_RECEPCION: number; ATENDIDA_HUMANO: number; IA_ACTIVA: number };
