import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Pago mixto = varias filas de `pagos` compartiendo `id_grupo_pago` (ver
// arena_gym_schema.sql). El listado pagina por operación lógica (un grupo
// cuenta como una sola posición), no por fila física, así que el
// agrupamiento se hace en SQL (no en JS sobre una página ya recortada).
const BASE_CTE = `
  WITH filtrado AS (
    SELECT p.id_pago, p.id_grupo_pago, p.monto, p.canal_cobro, p.fecha_pago,
           p.observaciones, p.anulado, r.id_registro AS reg_id_registro,
           c.nombre AS cliente_nombre, c.apellido AS cliente_apellido, c.telefono AS cliente_telefono,
           m.nombre AS membresia_nombre
      FROM pagos p
      JOIN registro_membresias r ON r.id_registro = p.id_registro
      JOIN clientes c ON c.id_cliente = r.id_cliente
      JOIN membresias m ON m.id_membresia = r.id_membresia
     WHERE (:idJornada::int IS NULL OR p.id_jornada = :idJornada)
       AND (:q::text IS NULL OR c.nombre ILIKE :qLike OR c.apellido ILIKE :qLike OR c.telefono ILIKE :qLike)
  ),
  grupos AS (
    SELECT COALESCE(id_grupo_pago::text, id_pago::text) AS grupo_key,
           MIN(id_grupo_pago::text) AS id_grupo_pago,
           MIN(fecha_pago) AS fecha_pago,
           SUM(monto) AS monto_total,
           bool_and(anulado) AS anulado,
           MAX(reg_id_registro) AS id_registro,
           MAX(cliente_nombre) AS cliente_nombre,
           MAX(cliente_apellido) AS cliente_apellido,
           MAX(cliente_telefono) AS cliente_telefono,
           MAX(membresia_nombre) AS membresia_nombre,
           json_agg(json_build_object(
             'id_pago', id_pago, 'canal_cobro', canal_cobro, 'monto', monto,
             'anulado', anulado, 'observaciones', observaciones
           ) ORDER BY id_pago) AS lineas
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarPagosAgrupados({ page, limit, q, idJornada } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  const replacements = {
    idJornada: idJornada ? Number(idJornada) : null,
    q: q || null,
    qLike: q ? `%${q}%` : null,
    limit: tamano,
    offset: (pagina - 1) * tamano,
  };

  const filas = await sequelize.query(
    `${BASE_CTE} SELECT * FROM grupos ORDER BY fecha_pago DESC, grupo_key LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );

  const [{ total }] = await sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM grupos`, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    data: filas.map((f) => ({
      grupo_key: f.grupo_key,
      id_grupo_pago: f.id_grupo_pago,
      fecha_pago: f.fecha_pago,
      monto_total: f.monto_total,
      anulado: f.anulado,
      registro: {
        id_registro: f.id_registro,
        cliente: { nombre: f.cliente_nombre, apellido: f.cliente_apellido, telefono: f.cliente_telefono },
        membresia: { nombre: f.membresia_nombre },
      },
      lineas: f.lineas,
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
