import { NextResponse } from 'next/server';
import { PropuestaRutina, Cliente, Evaluacion, Personal } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'ENTRENADOR']);
  if (prohibido) return prohibido;

  const { id } = await params;
  const propuesta = await PropuestaRutina.findByPk(id, {
    include: [
      { model: Cliente, as: 'cliente', attributes: ['nombre', 'apellido'] },
      { model: Evaluacion, as: 'evaluacion' },
      { model: Personal, as: 'solicitante', attributes: ['nombre', 'apellido'] },
    ],
  });
  if (!propuesta) {
    return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  }
  return NextResponse.json(propuesta);
}
