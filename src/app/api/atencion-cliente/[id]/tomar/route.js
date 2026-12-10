import { NextResponse } from 'next/server';
import { tomarConversacion } from '@/lib/db/tomarConversacion';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function POST(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'atencion', 'tomar');
  if (prohibido) return prohibido;

  const { id } = await params;
  const resultado = await tomarConversacion(id, payload.id_personal);

  if (!resultado) {
    return NextResponse.json(
      { error: 'Ya fue tomada por otro miembro del personal' },
      { status: 409 }
    );
  }

  return NextResponse.json(resultado, { status: 200 });
}
