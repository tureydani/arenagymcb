import { QueryTypes } from 'sequelize';
import sequelize from '@/lib/db/sequelize';

// Deriva una conversacion IA_ACTIVA a un humano. La guarda
// "WHERE estado = 'IA_ACTIVA'" es atomica en SQL: si la conversacion ya fue
// tomada o cerrada por otro camino, esta llamada no afecta ninguna fila y
// devuelve false en vez de pisar el estado.
export async function derivarHumano(idConversacion, motivo) {
  const filas = await sequelize.query(
    `UPDATE conversaciones
        SET estado = 'PENDIENTE_RECEPCION',
            motivo_derivacion = :motivo,
            fecha_derivacion = now(),
            id_personal_atiende = NULL
      WHERE id_conversacion = :idConversacion
        AND estado = 'IA_ACTIVA'
      RETURNING *`,
    { replacements: { idConversacion, motivo }, type: QueryTypes.SELECT }
  );

  return filas.length > 0;
}

export default derivarHumano;
