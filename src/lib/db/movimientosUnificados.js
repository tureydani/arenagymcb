import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';

const BASE_UNION = `
  WITH base AS (
    SELECT m.id_movimiento AS id, 'MOVIMIENTO' AS origen, m.tipo AS tipo,
           m.categoria::text AS categoria, m.concepto AS concepto,
           NULL::text AS canal_cobro, m.monto AS monto, m.fecha_hora AS fecha_hora,
           m.id_personal AS id_personal
      FROM movimientos_caja m
     WHERE m.id_jornada = :idJornada AND NOT m.anulado
    UNION ALL
    SELECT p.id_pago, 'PAGO', 'INGRESO', 'MEMBRESIAS', 'Pago de membresía',
           p.canal_cobro::text, p.monto, p.fecha_pago, p.id_personal
      FROM pagos p
     WHERE p.id_jornada = :idJornada AND NOT p.anulado
    UNION ALL
    SELECT v.id_venta, 'VENTA', 'INGRESO', 'VENTA_PRODUCTOS', 'Venta de productos',
           v.canal_cobro::text, v.total, v.fecha_venta, v.id_personal
      FROM ventas v
     WHERE v.id_jornada = :idJornada AND NOT v.anulado
  )
  SELECT b.*, pe.nombre || ' ' || pe.apellido AS responsable
    FROM base b
    JOIN personal pe ON pe.id_personal = b.id_personal
   WHERE (:tipo IS NULL OR b.tipo = :tipo)
     AND (:canal IS NULL OR b.canal_cobro = :canal)
`;

/**
 * Timeline unificada de una jornada: movimientos_caja + pagos + ventas,
 * sin anulados, paginada y filtrable por tipo/canal. Se construye con un
 * UNION ALL en SQL crudo (no 3 findAll + merge en JS) para que la
 * paginación y el orden salgan correctos y rápidos.
 */
export async function listarMovimientosUnificados(idJornada, { page, limit, tipo, canal } = {}) {
  const pagina = Math.max(1, Number(page) || 1);
  const tamano = Math.min(100, Math.max(1, Number(limit) || 20));

  const replacements = {
    idJornada,
    tipo: tipo || null,
    canal: canal || null,
    limit: tamano,
    offset: (pagina - 1) * tamano,
  };

  const filas = await sequelize.query(
    `${BASE_UNION} ORDER BY b.fecha_hora DESC, b.origen, b.id DESC LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT }
  );

  const [{ total }] = await sequelize.query(
    `SELECT count(*) AS total FROM (${BASE_UNION}) conteo`,
    { replacements, type: QueryTypes.SELECT }
  );

  return {
    data: filas.map((f) => ({
      id: f.id,
      origen: f.origen,
      tipo: f.tipo,
      categoria: f.categoria,
      concepto: f.concepto,
      canal_cobro: f.canal_cobro,
      monto: f.monto,
      fecha_hora: f.fecha_hora,
      responsable: f.responsable,
      anulable: true,
    })),
    total: Number(total),
    page: pagina,
    limit: tamano,
  };
}
