import { NextResponse } from 'next/server';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { JornadaCaja, Personal } from '@/lib/db/models';
import { construirCsvSecciones } from '@/lib/csv';
import { fechaBoliviaISO, horaBolivia24 } from '@/lib/fechaBolivia';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

const ENCABEZADOS_MOVIMIENTOS = ['Fecha', 'Hora', 'Tipo', 'Concepto', 'Canal', 'Categoría', 'Monto (Bs)', 'Responsable', 'Anulado'];

function nombreCompleto(personal) {
  return personal ? `${personal.nombre} ${personal.apellido}` : '';
}

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'caja', 'ver');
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

  const jornada = await JornadaCaja.findByPk(idJornada, {
    include: [
      { model: Personal, as: 'personalApertura', attributes: ['nombre', 'apellido'] },
      { model: Personal, as: 'personalCierre', attributes: ['nombre', 'apellido'] },
    ],
  });

  const { data: movimientos } = await listarMovimientosUnificados(idJornada, { todos: true });

  // Sección 1: encabezado informativo de la jornada (quién la abrió/cerró y
  // cuándo), para no tener que repetir el id de jornada en cada fila del
  // detalle como antes.
  const seccionInfo = [
    ['Jornada', `#${idJornada}`],
    ['Estado', resumen.estado],
    ['Fecha apertura', fechaBoliviaISO(jornada.fecha_apertura)],
    ['Responsable apertura', nombreCompleto(jornada.personalApertura)],
  ];
  if (jornada.fecha_cierre) {
    seccionInfo.push(['Fecha cierre', fechaBoliviaISO(jornada.fecha_cierre)]);
    seccionInfo.push(['Responsable cierre', nombreCompleto(jornada.personalCierre)]);
  }

  // Sección 2: detalle de movimientos, más reciente primero (mismo orden
  // que la pantalla de Caja Actual).
  const filasMovimientos = movimientos.map((m) => [
    fechaBoliviaISO(m.fecha_hora),
    horaBolivia24(m.fecha_hora),
    m.tipo,
    m.concepto,
    m.canal_cobro || '',
    m.categoria,
    Number(m.monto).toFixed(2),
    m.responsable,
    'NO',
  ]);

  // Sección 3: resumen financiero, con Bs a 2 decimales siempre (aunque la
  // columna venga del COALESCE(..,0) de la query SQL como '0' plano en vez
  // de '0.00' cuando la jornada CERRADA no tuvo movimientos en ese canal).
  const fmt = (v) => Number(v ?? 0).toFixed(2);
  const seccionResumen = [
    ['Concepto', 'Monto (Bs)'],
    ['Saldo inicial', fmt(resumen.saldo_inicial_efectivo)],
    ['Ingresos efectivo', fmt(resumen.ingresos_efectivo)],
    ['Ingresos QR', fmt(resumen.ingresos_qr)],
    ['Ingresos transferencia', fmt(resumen.ingresos_transferencia)],
    ['Ingresos tarjeta', fmt(resumen.ingresos_tarjeta)],
    ['Otros ingresos efectivo', fmt(resumen.otros_ingresos_efectivo)],
    ['Egresos efectivo', fmt(resumen.egresos_efectivo)],
    ['Efectivo esperado', fmt(resumen.efectivo_esperado)],
    ['Efectivo contado', resumen.efectivo_contado === null ? '' : fmt(resumen.efectivo_contado)],
    ['Diferencia', resumen.diferencia === null ? '' : fmt(resumen.diferencia)],
  ];

  const csv = construirCsvSecciones([seccionInfo, [ENCABEZADOS_MOVIMIENTOS, ...filasMovimientos], seccionResumen]);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="jornada-${idJornada}.csv"`,
    },
  });
}
