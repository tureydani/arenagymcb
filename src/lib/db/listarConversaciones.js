import { Conversacion, Personal } from './models';

// Lista conversaciones con paginacion, igual shape que listarAuditoria.
// Sin `estado` lista todas, ordenadas por fecha_ultimo_mensaje DESC.
export async function listarConversaciones({ estado, page, limit } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  const where = estado ? { estado } : {};

  const { rows, count } = await Conversacion.findAndCountAll({
    where,
    include: [{ model: Personal, as: 'personalAtiende' }],
    order: [['fecha_ultimo_mensaje', 'DESC']],
    limit: tamano,
    offset: (pagina - 1) * tamano,
  });

  return {
    data: rows.map((fila) => fila.get({ plain: true })),
    total: count,
    page: pagina,
    limit: tamano,
  };
}

export default listarConversaciones;
