import { NextResponse } from 'next/server';
import { listarMovimientosUnificados } from '@/lib/db/movimientosUnificados';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';
import { CANALES_COBRO } from '@/lib/canalesCobro';

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const tipo = searchParams.get('tipo');
  const canal = searchParams.get('canal');

  if (tipo && !['INGRESO', 'EGRESO'].includes(tipo)) {
    return NextResponse.json({ error: 'Tipo inválido: debe ser INGRESO o EGRESO' }, { status: 400 });
  }
  if (canal && !CANALES_COBRO.includes(canal)) {
    return NextResponse.json({ error: 'Canal de cobro inválido' }, { status: 400 });
  }

  const resultado = await listarMovimientosUnificados(Number(id), {
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    tipo,
    canal,
  });
  return NextResponse.json(resultado);
}
