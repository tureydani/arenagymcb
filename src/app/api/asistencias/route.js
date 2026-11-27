import { NextResponse } from 'next/server';
import { Op } from 'sequelize';
import { Asistencia, Cliente, RegistroMembresia, Membresia } from '@/lib/db/models';
import { listarPaginado } from '@/lib/db/listarPaginado';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { crearAsistencia, ErrorAsistencia } from '@/lib/db/crearAsistencia';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'asistencias', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q');

  const resultado = await listarPaginado(Asistencia, {
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    order: [['fecha_hora', 'DESC']],
    include: [
      {
        model: Cliente,
        as: 'cliente',
        attributes: ['nombre', 'apellido', 'telefono'],
        required: !!q,
        where: q
          ? {
              [Op.or]: [
                { nombre: { [Op.iLike]: `%${q}%` } },
                { apellido: { [Op.iLike]: `%${q}%` } },
                { telefono: { [Op.iLike]: `%${q}%` } },
              ],
            }
          : undefined,
      },
      {
        model: RegistroMembresia,
        as: 'registro',
        attributes: ['id_registro'],
        include: [{ model: Membresia, as: 'membresia', attributes: ['nombre'] }],
      },
    ],
  });
  return NextResponse.json(resultado);
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'asistencias', 'crear');
  if (prohibido) return prohibido;

  const body = await request.json();
  const { id_cliente, metodo } = body;

  if (!id_cliente || !['QR', 'MANUAL'].includes(metodo)) {
    return NextResponse.json({ error: 'El cliente y el método (QR o MANUAL) son obligatorios' }, { status: 400 });
  }

  try {
    const asistencia = await crearAsistencia({ id_cliente, metodo, id_personal: payload.id_personal });
    return NextResponse.json(asistencia, { status: 201 });
  } catch (err) {
    if (err instanceof ErrorAsistencia) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
