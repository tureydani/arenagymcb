import { Conversacion, Personal } from './models';
import { ultimosMensajesPorConversacion } from './ultimosMensajesPorConversacion';
import { contarConversacionesPorEstado } from './contarConversacionesPorEstado';

// Lista conversaciones con paginacion, igual shape que listarAuditoria.
// Sin `estado` lista todas, ordenadas por fecha_ultimo_mensaje DESC. Con
// `id`, ignora estado/page/limit y devuelve esa sola conversacion (o
// data vacio si no existe): lo usa el frontend para refrescar la
// conversacion abierta sin importar que pestana este activa.
export async function listarConversaciones({ estado, id, page, limit } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  const where = id ? { id_conversacion: id } : estado ? { estado } : {};
  const limitEfectivo = id ? 1 : tamano;
  const offsetEfectivo = id ? 0 : (pagina - 1) * tamano;

  const [{ rows, count }, conteos] = await Promise.all([
    Conversacion.findAndCountAll({
      where,
      include: [{ model: Personal, as: 'personalAtiende' }],
      order: [['fecha_ultimo_mensaje', 'DESC']],
      limit: limitEfectivo,
      offset: offsetEfectivo,
    }),
    contarConversacionesPorEstado(),
  ]);

  const filas = rows.map((fila) => fila.get({ plain: true }));
  const ultimosMensajes = await ultimosMensajesPorConversacion(
    filas.map((f) => f.id_conversacion)
  );

  return {
    data: filas.map((fila) => ({
      ...fila,
      ultimo_mensaje: ultimosMensajes.get(fila.id_conversacion) ?? null,
    })),
    total: count,
    page: pagina,
    limit: tamano,
    conteos,
  };
}

export default listarConversaciones;
