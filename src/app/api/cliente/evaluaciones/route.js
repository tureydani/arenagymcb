import { NextResponse } from 'next/server';
import { Evaluacion } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const evaluaciones = await Evaluacion.findAll({
    where: { id_cliente: payload.id_cliente },
    order: [['fecha', 'DESC']],
  });
  return NextResponse.json(evaluaciones);
}
