import { NextResponse } from 'next/server';
import { JornadaCaja, VJornadaResumen } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

// La pantalla de caja consulta esto al cargar para saber si hay una
// jornada abierta y, si la hay, su resumen (de la vista) sin tener que
// pedir una lista y filtrar en el cliente.
export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const jornada = await JornadaCaja.findOne({ where: { estado: 'ABIERTA' } });
  if (!jornada) {
    return NextResponse.json(null);
  }

  const resumen = await VJornadaResumen.findByPk(jornada.id_jornada);
  return NextResponse.json({ ...jornada.toJSON(), resumen });
}
