import { NextResponse } from 'next/server';
import { Notificacion } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

export async function PATCH(request, { params }) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { id } = await params;
  const { leida } = await request.json();

  const notificacion = await Notificacion.findOne({ where: { id_notificacion: id, id_cliente: payload.id_cliente } });
  if (!notificacion) {
    return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  }

  await notificacion.update({ leida: !!leida });
  return NextResponse.json(notificacion);
}

export async function DELETE(request, { params }) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { id } = await params;
  const notificacion = await Notificacion.findOne({ where: { id_notificacion: id, id_cliente: payload.id_cliente } });
  if (!notificacion) {
    return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  }

  await notificacion.destroy();
  return NextResponse.json({ message: 'Notificación eliminada' });
}
