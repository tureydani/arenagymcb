import { NextResponse } from 'next/server';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { construirCsv } from '@/lib/csv';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

const ENCABEZADOS = ['jornada', 'fecha', 'hora', 'tipo', 'concepto', 'canal', 'categoria', 'monto_bs', 'responsable', 'anulado'];

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const { id } = await params;
  const idJornada = Number(id);

  const resumen = await obtenerResumenJornada(idJornada);
  if (!resumen) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const { data: movimientos } = await listarMovimientosUnificados(idJornada, { limit: 10000 });

  const filas = movimientos.map((m) => {
    const fecha = new Date(m.fecha_hora);
    return [
      idJornada,
      fecha.toISOString().slice(0, 10),
      fecha.toLocaleTimeString('es-BO'),
      m.tipo,
      m.concepto,
      m.canal_cobro || '',
      m.categoria,
      Number(m.monto).toFixed(2),
      m.responsable,
      'NO',
    ];
  });

  filas.push([]);
  filas.push(['saldo_inicial', resumen.saldo_inicial_efectivo]);
  filas.push(['ingresos_efectivo', resumen.ingresos_efectivo]);
  filas.push(['ingresos_qr', resumen.ingresos_qr]);
  filas.push(['ingresos_transferencia', resumen.ingresos_transferencia]);
  filas.push(['ingresos_tarjeta', resumen.ingresos_tarjeta]);
  filas.push(['otros_ingresos_efectivo', resumen.otros_ingresos_efectivo]);
  filas.push(['egresos_efectivo', resumen.egresos_efectivo]);
  filas.push(['efectivo_esperado', resumen.efectivo_esperado]);
  filas.push(['efectivo_contado', resumen.efectivo_contado]);
  filas.push(['diferencia', resumen.diferencia]);

  const csv = construirCsv(filas, ENCABEZADOS);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="jornada-${idJornada}.csv"`,
    },
  });
}
