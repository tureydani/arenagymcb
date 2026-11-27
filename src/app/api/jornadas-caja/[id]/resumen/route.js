import { NextResponse } from 'next/server';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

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
  return NextResponse.json(resumen);
}
