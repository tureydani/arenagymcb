import { QueryTypes } from 'sequelize';
import sequelize from './sequelize';
import { JornadaCaja, VJornadaResumen } from './models';

const QUERY_DESGLOSE_CERRADA = `
  WITH ing AS (
    SELECT canal_cobro, monto FROM pagos
     WHERE id_jornada = :id AND (NOT anulado OR anulado_at > :fechaCierre)
    UNION ALL
    SELECT canal_cobro, total FROM ventas
     WHERE id_jornada = :id AND (NOT anulado OR anulado_at > :fechaCierre)
  ), ing_j AS (
    SELECT
      COALESCE(sum(monto) FILTER (WHERE canal_cobro = 'EFECTIVO'), 0)      AS ingresos_efectivo,
      COALESCE(sum(monto) FILTER (WHERE canal_cobro = 'QR'), 0)            AS ingresos_qr,
      COALESCE(sum(monto) FILTER (WHERE canal_cobro = 'TRANSFERENCIA'), 0) AS ingresos_transferencia,
      COALESCE(sum(monto) FILTER (WHERE canal_cobro = 'TARJETA'), 0)       AS ingresos_tarjeta
    FROM ing
  ), mov AS (
    SELECT
      COALESCE(sum(monto) FILTER (WHERE tipo = 'INGRESO'), 0) AS otros_ingresos_efectivo,
      COALESCE(sum(monto) FILTER (WHERE tipo = 'EGRESO'), 0)  AS egresos_efectivo
    FROM movimientos_caja
   WHERE id_jornada = :id AND (NOT anulado OR anulado_at > :fechaCierre)
  )
  SELECT * FROM ing_j, mov
`;

const QUERY_ANULACIONES_POSTERIORES = `
  SELECT 'PAGO' AS origen, id_pago AS id, motivo_anulacion AS motivo, anulado_at,
         monto, p2.nombre || ' ' || p2.apellido AS anulado_por
    FROM pagos p JOIN personal p2 ON p2.id_personal = p.anulado_por
   WHERE p.id_jornada = :id AND p.anulado AND p.anulado_at > :fechaCierre
  UNION ALL
  SELECT 'VENTA', id_venta, motivo_anulacion, anulado_at, total, p2.nombre || ' ' || p2.apellido
    FROM ventas v JOIN personal p2 ON p2.id_personal = v.anulado_por
   WHERE v.id_jornada = :id AND v.anulado AND v.anulado_at > :fechaCierre
  UNION ALL
  SELECT 'MOVIMIENTO', id_movimiento, motivo_anulacion, anulado_at, monto, p2.nombre || ' ' || p2.apellido
    FROM movimientos_caja m JOIN personal p2 ON p2.id_personal = m.anulado_por
   WHERE m.id_jornada = :id AND m.anulado AND m.anulado_at > :fechaCierre
  ORDER BY anulado_at
`;

async function resumenAbierta(jornada) {
  const vista = await VJornadaResumen.findByPk(jornada.id_jornada);
  return {
    id_jornada: jornada.id_jornada,
    estado: 'ABIERTA',
    saldo_inicial_efectivo: vista.saldo_inicial_efectivo,
    ingresos_efectivo: vista.ingresos_efectivo,
    ingresos_qr: vista.ingresos_qr,
    ingresos_transferencia: vista.ingresos_transferencia,
    ingresos_tarjeta: vista.ingresos_tarjeta,
    otros_ingresos_efectivo: vista.otros_ingresos_efectivo,
    egresos_efectivo: vista.egresos_efectivo,
    efectivo_esperado: vista.efectivo_esperado_calculado,
    efectivo_contado: vista.efectivo_contado,
    diferencia: vista.diferencia,
    anulaciones_posteriores: null,
  };
}

async function resumenCerrada(jornada) {
  const fechaCierre = jornada.fecha_cierre;

  const desglose = await sequelize.query(QUERY_DESGLOSE_CERRADA, {
    replacements: { id: jornada.id_jornada, fechaCierre },
    type: QueryTypes.SELECT,
  });
  const fila = desglose[0] || {};

  const anulaciones = fechaCierre
    ? await sequelize.query(QUERY_ANULACIONES_POSTERIORES, {
        replacements: { id: jornada.id_jornada, fechaCierre },
        type: QueryTypes.SELECT,
      })
    : [];
  const detalle = anulaciones.map((fila) => ({
    origen: fila.origen,
    id: fila.id,
    motivo: fila.motivo,
    anulado_por: fila.anulado_por,
    anulado_at: fila.anulado_at,
    monto: fila.monto,
  }));
  const monto = detalle.reduce((acc, d) => acc + Number(d.monto), 0);

  return {
    id_jornada: jornada.id_jornada,
    estado: 'CERRADA',
    saldo_inicial_efectivo: jornada.saldo_inicial_efectivo,
    ingresos_efectivo: String(fila.ingresos_efectivo ?? '0.00'),
    ingresos_qr: String(fila.ingresos_qr ?? '0.00'),
    ingresos_transferencia: String(fila.ingresos_transferencia ?? '0.00'),
    ingresos_tarjeta: String(fila.ingresos_tarjeta ?? '0.00'),
    otros_ingresos_efectivo: String(fila.otros_ingresos_efectivo ?? '0.00'),
    egresos_efectivo: String(fila.egresos_efectivo ?? '0.00'),
    efectivo_esperado: jornada.efectivo_esperado,
    efectivo_contado: jornada.efectivo_contado,
    diferencia: jornada.diferencia,
    anulaciones_posteriores: {
      cantidad: detalle.length,
      monto: monto.toFixed(2),
      detalle,
    },
  };
}

/**
 * Resumen de una jornada: ABIERTA se calcula en vivo (v_jornada_resumen);
 * CERRADA usa los valores congelados en jornadas_caja (esperado/contado/
 * diferencia nunca se recalculan) y agrega las anulaciones posteriores al
 * cierre como una nota aparte, sin afectar esos valores.
 */
export async function obtenerResumenJornada(idJornada) {
  const jornada = await JornadaCaja.findByPk(idJornada);
  if (!jornada) return null;

  return jornada.estado === 'ABIERTA' ? resumenAbierta(jornada) : resumenCerrada(jornada);
}
