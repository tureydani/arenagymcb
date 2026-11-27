import { NextResponse } from 'next/server';
import { Notificacion } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

export async function PATCH(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const [cantidad] = await Notificacion.update(
    { leida: true },
    { where: { id_cliente: payload.id_cliente, leida: false } }
  );
  return NextResponse.json({ cantidad });
}
