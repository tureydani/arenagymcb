import { NextResponse } from 'next/server';
import { Rutina, RutinaEjercicio, Maquina } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';
import { rutinaConCumplimiento } from '@/lib/db/rutinaClienteShape';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const rutinas = await Rutina.findAll({
    where: { id_cliente: payload.id_cliente },
    include: [{ model: RutinaEjercicio, as: 'ejercicios', include: [{ model: Maquina, as: 'maquina' }] }],
    order: [['created_at', 'DESC']],
  });

  return NextResponse.json(await Promise.all(rutinas.map(rutinaConCumplimiento)));
}
