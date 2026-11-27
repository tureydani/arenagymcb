import { NextResponse } from 'next/server';
import { Rutina, RutinaEjercicio, Maquina } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';
import { rutinaConCumplimiento } from '@/lib/db/rutinaClienteShape';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const rutina = await Rutina.findOne({
    where: { id_cliente: payload.id_cliente, estado: 'ACTIVA' },
    include: [{ model: RutinaEjercicio, as: 'ejercicios', include: [{ model: Maquina, as: 'maquina' }] }],
  });

  if (!rutina) return NextResponse.json(null);
  return NextResponse.json(await rutinaConCumplimiento(rutina));
}
