import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Un mensaje por conversacion (el mas reciente), via DISTINCT ON de
// Postgres: mas barato que traer todos los mensajes de cada conversacion
// y reducir en JS.
export async function ultimosMensajesPorConversacion(ids) {
  const mapa = new Map();
  if (!ids || ids.length === 0) return mapa;

  const filas = await sequelize.query(
    `SELECT DISTINCT ON (id_conversacion) id_conversacion, emisor, contenido
       FROM mensajes
      WHERE id_conversacion IN (:ids)
      ORDER BY id_conversacion, fecha_hora DESC`,
    { replacements: { ids }, type: QueryTypes.SELECT }
  );

  for (const fila of filas) {
    mapa.set(fila.id_conversacion, { emisor: fila.emisor, contenido: fila.contenido });
  }

  return mapa;
}

export default ultimosMensajesPorConversacion;
