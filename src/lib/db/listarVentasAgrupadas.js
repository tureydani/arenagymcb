import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

// Venta mixta = varias filas de `ventas` compartiendo `id_grupo_venta` (ver
// arena_gym_schema.sql). Solo la fila primaria del grupo (MIN(id_venta), la
// primera creada) carga `detalle_ventas`; las demás son líneas de cobro
// puras. El listado pagina por operación lógica, agrupando en SQL (mismo
// patrón que src/lib/db/listarPagosAgrupados.js).
const BASE_CTE = `
  WITH filtrado AS (
    SELECT v.id_venta, v.id_grupo_venta, v.total, v.canal_cobro, v.fecha_venta, v.anulado, v.id_cliente,
           c.nombre AS cliente_nombre, c.apellido AS cliente_apellido, c.telefono AS cliente_telefono
      FROM ventas v
      LEFT JOIN clientes c ON c.id_cliente = v.id_cliente
     WHERE (:idJornada::int IS NULL OR v.id_jornada = :idJornada)
       AND (:q::text IS NULL OR c.nombre ILIKE :qLike OR c.apellido ILIKE :qLike OR c.telefono ILIKE :qLike)
  ),
  grupos AS (
    SELECT COALESCE(id_grupo_venta::text, id_venta::text) AS grupo_key,
           MIN(id_grupo_venta::text) AS id_grupo_venta,
           MIN(fecha_venta) AS fecha_venta,
           SUM(total) AS monto_total,
           bool_and(anulado) AS anulado,
           MIN(id_venta) AS id_venta_primaria,
           MAX(id_cliente) AS id_cliente,
           MAX(cliente_nombre) AS cliente_nombre,
           MAX(cliente_apellido) AS cliente_apellido,
           MAX(cliente_telefono) AS cliente_telefono,
           json_agg(json_build_object(
             'id_venta', id_venta, 'canal_cobro', canal_cobro, 'monto', total, 'anulado', anulado
           ) ORDER BY id_venta) AS lineas
      FROM filtrado
     GROUP BY grupo_key
  )
`;

export async function listarVentasAgrupadas({ page, limit, q, idJornada } = {}) {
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
    `${BASE_CTE}
     SELECT g.*,
       (SELECT json_agg(json_build_object(
          'id_detalle', d.id_detalle, 'cantidad', d.cantidad, 'precio_unitario', d.precio_unitario,
          'es_mayoreo', d.es_mayoreo, 'subtotal', d.subtotal, 'producto', json_build_object('nombre', p.nombre)
        ) ORDER BY d.id_detalle)
          FROM detalle_ventas d JOIN productos p ON p.id_producto = d.id_producto
         WHERE d.id_venta = g.id_venta_primaria) AS productos
     FROM grupos g
     ORDER BY g.fecha_venta DESC, g.grupo_key
     LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );

  const [{ total }] = await sequelize.query(`${BASE_CTE} SELECT count(*) AS total FROM grupos`, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    data: filas.map((f) => ({
      grupo_key: f.grupo_key,
      id_grupo_venta: f.id_grupo_venta,
      fecha_venta: f.fecha_venta,
      monto_total: f.monto_total,
      anulado: f.anulado,
      cliente: f.id_cliente ? { nombre: f.cliente_nombre, apellido: f.cliente_apellido, telefono: f.cliente_telefono } : null,
      lineas: f.lineas,
      productos: f.productos ?? [],
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
