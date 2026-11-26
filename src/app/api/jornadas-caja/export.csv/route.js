import { NextResponse } from 'next/server';
import { JornadaCaja, Personal } from '@/lib/db/models';
import { construirCsv } from '@/lib/csv';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';
import { construirFiltrosHistorial } from '../route';

const ENCABEZADOS = [
  'id_jornada', 'fecha_apertura', 'fecha_cierre', 'responsable_apertura', 'responsable_cierre',
  'estado', 'saldo_inicial', 'efectivo_esperado', 'efectivo_contado', 'diferencia', 'diferencia_cero',
];

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);

  // Sin paginación: la exportación del historial es el conjunto filtrado
  // completo (límite deliberado del alcance, no un TODO pendiente — si el
  // volumen de jornadas llegara a importar, se revisa entonces).
  const jornadas = await JornadaCaja.findAll({
    where: construirFiltrosHistorial(searchParams),
    include: [
      { model: Personal, as: 'personalApertura', attributes: ['nombre', 'apellido'] },
      { model: Personal, as: 'personalCierre', attributes: ['nombre', 'apellido'] },
    ],
    order: [['fecha_apertura', 'DESC']],
  });

  const filas = jornadas.map((j) => [
    j.id_jornada,
    j.fecha_apertura.toISOString(),
    j.fecha_cierre ? j.fecha_cierre.toISOString() : '',
    `${j.personalApertura.nombre} ${j.personalApertura.apellido}`,
    j.personalCierre ? `${j.personalCierre.nombre} ${j.personalCierre.apellido}` : '',
    j.estado,
    j.saldo_inicial_efectivo,
    j.efectivo_esperado,
    j.efectivo_contado,
    j.diferencia,
    j.estado === 'CERRADA' ? (Number(j.diferencia) === 0 ? 'SI' : 'NO') : '',
  ]);

  const csv = construirCsv(filas, ENCABEZADOS);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="historial-cajas.csv"',
    },
  });
}
