import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Devuelve una conversacion ATENDIDA_HUMANO a la IA. La guarda exige que sea
// el mismo personal que la tomo; si no coincide (o no esta en ese estado) no
// afecta ninguna fila y devuelve null.
export async function devolverConversacionIA(idConversacion, idPersonal) {
  const filas = await sequelize.query(
    `UPDATE conversaciones
        SET estado = 'IA_ACTIVA', id_personal_atiende = NULL
      WHERE id_conversacion = :idConversacion
        AND estado = 'ATENDIDA_HUMANO'
        AND id_personal_atiende = :idPersonal
      RETURNING *`,
    { replacements: { idConversacion, idPersonal }, type: QueryTypes.SELECT }
  );

  return filas[0] ?? null;
}

export default devolverConversacionIA;
