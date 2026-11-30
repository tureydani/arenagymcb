import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';
import { ENTIDADES_AUDITORIA } from '../auditoriaEntidades';

const FECHA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_LA_PAZ = '-04:00'; // America/La_Paz no tiene horario de verano

const BASE_CTE = `
  WITH filtrado AS (
    SELECT a.id_auditoria, a.entidad, a.id_entidad, a.id_personal, a.motivo,
           a.datos_anteriores, a.datos_nuevos, a.fecha_hora,
           pe.nombre || ' ' || pe.apellido AS personal_nombre,
           (a.datos_nuevos->>'id_jornada')::int AS id_jornada,
           COALESCE(a.datos_nuevos->>'monto', a.datos_nuevos->>'total', a.datos_nuevos->>'precio')::numeric AS monto,
           a.datos_nuevos->>'id_grupo_venta' AS id_grupo_venta,
           a.datos_nuevos->>'id_grupo_pago' AS id_grupo_pago
      FROM auditoria a
      JOIN personal pe ON pe.id_personal = a.id_personal
     WHERE a.accion = 'ANULAR'
       AND (:idPersonal::int IS NULL OR a.id_personal = :idPersonal)
       AND (:entidad::text IS NULL OR a.entidad = :entidad)
       AND (:idJornada::int IS NULL OR (a.datos_nuevos->>'id_jornada')::int = :idJornada)
       AND (:desde::timestamptz IS NULL OR a.fecha_hora >= :desde)
       AND (:hasta::timestamptz IS NULL OR a.fecha_hora <= :hasta)
  ),
  agrupado AS (
    SELECT COALESCE(id_grupo_venta, id_grupo_pago, id_auditoria::text) AS grupo_key,
           MIN(id_auditoria) AS id_auditoria,
           MAX(entidad) AS entidad,
           MAX(id_personal) AS id_personal,
           MAX(personal_nombre) AS personal_nombre,
           MAX(motivo) AS motivo,
           MIN(fecha_hora) AS fecha_hora,
           SUM(monto) AS monto,
           MAX(id_jornada) AS id_jornada,
           json_agg(json_build_object(
             'id_auditoria', id_auditoria, 'id_entidad', id_entidad,
             'datos_anteriores', datos_anteriores, 'datos_nuevos', datos_nuevos
           ) ORDER BY id_auditoria) AS detalle
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarAuditoria({ page, limit, idPersonal, entidad, desde, hasta, idJornada } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  // Un filtro que no se puede interpretar nunca llega a Postgres como un
  // valor roto: se convierte en un valor que no matchea nada (-1, entidad
  // inválida), para que la respuesta sea una lista vacía, no un 500.
  const idPersonalValido = idPersonal != null && /^\d+$/.test(String(idPersonal)) ? Number(idPersonal) : (idPersonal != null ? -1 : null);
  const idJornadaValido = idJornada != null && /^\d+$/.test(String(idJornada)) ? Number(idJornada) : (idJornada != null ? -1 : null);
  const entidadValida = entidad != null ? (Object.keys(ENTIDADES_AUDITORIA).includes(entidad) ? entidad : '__invalido__') : null;
  const desdeValida = desde && FECHA_VALIDA.test(desde) ? new Date(`${desde}T00:00:00.000${OFFSET_LA_PAZ}`) : (desde ? new Date(NaN) : null);
  const hastaValida = hasta && FECHA_VALIDA.test(hasta) ? new Date(`${hasta}T23:59:59.999${OFFSET_LA_PAZ}`) : (hasta ? new Date(NaN) : null);

  const replacements = {
    idPersonal: idPersonalValido,
    entidad: entidadValida,
    idJornada: idJornadaValido,
    desde: desdeValida && !Number.isNaN(desdeValida.getTime()) ? desdeValida : (desde ? new Date(8640000000000000) : null),
    hasta: hastaValida && !Number.isNaN(hastaValida.getTime()) ? hastaValida : (hasta ? new Date(-8640000000000000) : null),
    limit: tamano,
    offset: (pagina - 1) * tamano,
  };

  const filas = await sequelize.query(
    `${BASE_CTE} SELECT * FROM agrupado ORDER BY fecha_hora DESC, grupo_key DESC LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );
  const [{ total }] = await sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM agrupado`, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    data: filas.map((f) => ({
      id_auditoria: f.id_auditoria,
      entidad: f.entidad,
      id_personal: f.id_personal,
      personal_nombre: f.personal_nombre,
      motivo: f.motivo,
      fecha_hora: f.fecha_hora,
      monto: f.monto,
      id_jornada: f.id_jornada,
      detalle: f.detalle,
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
