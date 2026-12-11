import { NextResponse } from 'next/server';
import { listarConversaciones } from '@/lib/db/listarConversaciones';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'atencion', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const resultado = await listarConversaciones({
    estado: searchParams.get('estado'),
    id: searchParams.get('id'),
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
  });
  return NextResponse.json(resultado);
}
