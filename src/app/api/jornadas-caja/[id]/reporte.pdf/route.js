import { NextResponse } from 'next/server';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { generarReportePdfJornada } from '@/lib/pdf/reporteCaja';
import { JornadaCaja, Personal } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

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

  const jornada = await JornadaCaja.findByPk(idJornada, {
    include: [
      { model: Personal, as: 'personalApertura', attributes: ['nombre', 'apellido'] },
      { model: Personal, as: 'personalCierre', attributes: ['nombre', 'apellido'] },
    ],
  });
  const { data: movimientos } = await listarMovimientosUnificados(idJornada, { todos: true });

  const buffer = await generarReportePdfJornada({
    jornada,
    resumen,
    movimientos,
    exportadoPor: `${payload.nombre} ${payload.apellido}`,
    responsableApertura: `${jornada.personalApertura.nombre} ${jornada.personalApertura.apellido}`,
    responsableCierre: jornada.personalCierre ? `${jornada.personalCierre.nombre} ${jornada.personalCierre.apellido}` : null,
  });

  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="jornada-${idJornada}.pdf"`,
    },
  });
}
