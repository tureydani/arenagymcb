import { NextResponse } from 'next/server';
import { Meta } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

// Solo lectura: metas.id_entrenador es NOT NULL — crear/editar es
// responsabilidad del entrenador (RF-37), no del cliente.
export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const metas = await Meta.findAll({
    where: { id_cliente: payload.id_cliente },
    order: [['created_at', 'DESC']],
  });
  return NextResponse.json(metas);
}
