import { NextResponse } from 'next/server';
import { devolverConversacionIA } from '@/lib/db/devolverConversacionIA';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function POST(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'atencion', 'responder');
  if (prohibido) return prohibido;

  const { id } = await params;
  const resultado = await devolverConversacionIA(id, payload.id_personal);

  if (!resultado) {
    return NextResponse.json(
      { error: 'No esta asignada a este usuario' },
      { status: 409 }
    );
  }

  return NextResponse.json(resultado, { status: 200 });
}
