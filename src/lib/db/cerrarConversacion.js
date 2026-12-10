import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Cierra una conversacion ATENDIDA_HUMANO. Misma guarda que
// devolverConversacionIA: solo el personal que la tomo puede cerrarla.
export async function cerrarConversacion(idConversacion, idPersonal) {
  const filas = await sequelize.query(
    `UPDATE conversaciones
        SET estado = 'CERRADA', fecha_cierre = now()
      WHERE id_conversacion = :idConversacion
        AND estado = 'ATENDIDA_HUMANO'
        AND id_personal_atiende = :idPersonal
      RETURNING *`,
    { replacements: { idConversacion, idPersonal }, type: QueryTypes.SELECT }
  );

  return filas[0] ?? null;
}

export default cerrarConversacion;
