import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Toma una conversacion PENDIENTE_RECEPCION para un personal. La guarda
// "WHERE estado='PENDIENTE_RECEPCION' AND id_personal_atiende IS NULL" es
// atomica en SQL: si dos llamadas corren sobre la misma fila, solo una
// actualiza una fila y gana la carrera; la otra no afecta ninguna fila y
// recibe null.
export async function tomarConversacion(idConversacion, idPersonal) {
  const filas = await sequelize.query(
    `UPDATE conversaciones
        SET estado = 'ATENDIDA_HUMANO', id_personal_atiende = :idPersonal, fecha_toma = now()
      WHERE id_conversacion = :idConversacion
        AND estado = 'PENDIENTE_RECEPCION'
        AND id_personal_atiende IS NULL
      RETURNING *`,
    { replacements: { idConversacion, idPersonal }, type: QueryTypes.SELECT }
  );

  return filas[0] ?? null;
}

export default tomarConversacion;
