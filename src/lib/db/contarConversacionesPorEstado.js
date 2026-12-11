import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

const ESTADOS_CONTADOS = ['PENDIENTE_RECEPCION', 'ATENDIDA_HUMANO', 'IA_ACTIVA'];

// Conteos para el header de la bandeja. CERRADA nunca se cuenta: no es un
// estado "vivo" que requiera atencion.
export async function contarConversacionesPorEstado() {
  const filas = await sequelize.query(
    `SELECT estado, COUNT(*)::int AS total
       FROM conversaciones
      WHERE estado IN (:estados)
      GROUP BY estado`,
    { replacements: { estados: ESTADOS_CONTADOS }, type: QueryTypes.SELECT }
  );

  const conteos = { PENDIENTE_RECEPCION: 0, ATENDIDA_HUMANO: 0, IA_ACTIVA: 0 };
  for (const fila of filas) {
    conteos[fila.estado] = fila.total;
  }

  return conteos;
}

export default contarConversacionesPorEstado;
