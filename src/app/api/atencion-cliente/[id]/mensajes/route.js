import { NextResponse } from 'next/server';
import { listarMensajesConversacion } from '@/lib/db/listarMensajesConversacion';
import { responderConversacionPersonal } from '@/lib/db/responderConversacionPersonal';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'atencion', 'ver');
  if (prohibido) return prohibido;

  const { id } = await params;
  const data = await listarMensajesConversacion(id);
  return NextResponse.json({ data });
}

export async function POST(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'atencion', 'responder');
  if (prohibido) return prohibido;

  const { id } = await params;
  const { contenido } = await request.json();

  const resultado = await responderConversacionPersonal({
    idConversacion: id,
    idPersonal: payload.id_personal,
    contenido,
  });

  if (!resultado.ok) {
    return NextResponse.json(
      { error: 'La conversacion no esta asignada a este usuario' },
      { status: 409 }
    );
  }

  return NextResponse.json(resultado.mensaje, { status: 201 });
}
