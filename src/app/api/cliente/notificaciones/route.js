import { NextResponse } from 'next/server';
import { Notificacion } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const notificaciones = await Notificacion.findAll({
    where: { id_cliente: payload.id_cliente },
    order: [['created_at', 'DESC']],
  });
  return NextResponse.json(notificaciones);
}
