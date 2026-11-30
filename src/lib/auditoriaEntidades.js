// Mismos nombres de tabla que usa el trigger `fn_auditar_anulacion`
// (TG_TABLE_NAME) al insertar en `auditoria`. Única lista: la usan el
// filtro del listado (whitelist) y la pantalla (etiquetas/select).
export const ENTIDADES_AUDITORIA = {
  pagos: 'Pago',
  ventas: 'Venta',
  registro_membresias: 'Inscripción',
  asistencias: 'Asistencia',
  movimientos_caja: 'Movimiento de caja',
};
