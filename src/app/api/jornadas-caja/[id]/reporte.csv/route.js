import { NextResponse } from 'next/server';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { construirCsv } from '@/lib/csv';
import { fechaBoliviaISO, horaBolivia } from '@/lib/fechaBolivia';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

const ENCABEZADOS = ['jornada', 'fecha', 'hora', 'tipo', 'concepto', 'canal', 'categoria', 'monto_bs', 'responsable', 'anulado'];

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const { id } = await params;
  const idJornada = Number(id);
  if (!Number.isInteger(idJornada)) {
    return NextResponse.json({ error: 'Id de jornada inválido' }, { status: 400 });
  }

  const resumen = await obtenerResumenJornada(idJornada);
  if (!resumen) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const { data: movimientos } = await listarMovimientosUnificados(idJornada, { todos: true });

  const filas = movimientos.map((m) => [
    idJornada,
    fechaBoliviaISO(m.fecha_hora),
    horaBolivia(m.fecha_hora),
    m.tipo,
    m.concepto,
    m.canal_cobro || '',
    m.categoria,
    Number(m.monto).toFixed(2),
    m.responsable,
    'NO',
  ]);

  // Bs con 2 decimales siempre, aunque la columna venga del COALESCE(..,0)
  // de la query SQL (un '0' plano cuando la jornada CERRADA no tuvo
  // movimientos en ese canal) en vez de '0.00'.
  const fmt = (v) => Number(v ?? 0).toFixed(2);
  filas.push([]);
  filas.push(['saldo_inicial', fmt(resumen.saldo_inicial_efectivo)]);
  filas.push(['ingresos_efectivo', fmt(resumen.ingresos_efectivo)]);
  filas.push(['ingresos_qr', fmt(resumen.ingresos_qr)]);
  filas.push(['ingresos_transferencia', fmt(resumen.ingresos_transferencia)]);
  filas.push(['ingresos_tarjeta', fmt(resumen.ingresos_tarjeta)]);
  filas.push(['otros_ingresos_efectivo', fmt(resumen.otros_ingresos_efectivo)]);
  filas.push(['egresos_efectivo', fmt(resumen.egresos_efectivo)]);
  filas.push(['efectivo_esperado', fmt(resumen.efectivo_esperado)]);
  filas.push(['efectivo_contado', resumen.efectivo_contado === null ? '' : fmt(resumen.efectivo_contado)]);
  filas.push(['diferencia', resumen.diferencia === null ? '' : fmt(resumen.diferencia)]);

  const csv = construirCsv(filas, ENCABEZADOS);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="jornada-${idJornada}.csv"`,
    },
  });
}
