import { NextResponse } from 'next/server';
import { RegistroCumplimiento, RutinaEjercicio, Rutina } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

async function ejercicioDeLaRutinaActivaDelCliente(id_rutina_ejercicio, id_cliente) {
  return RutinaEjercicio.findOne({
    where: { id_rutina_ejercicio },
    include: [{ model: Rutina, as: 'rutina', where: { id_cliente, estado: 'ACTIVA' }, required: true }],
  });
}

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const idEjercicio = searchParams.get('id_rutina_ejercicio');
  if (!idEjercicio) {
    return NextResponse.json({ error: 'id_rutina_ejercicio es obligatorio' }, { status: 400 });
  }

  const ejercicio = await RutinaEjercicio.findOne({
    where: { id_rutina_ejercicio: idEjercicio },
    include: [{ model: Rutina, as: 'rutina', where: { id_cliente: payload.id_cliente }, required: true }],
  });
  if (!ejercicio) {
    return NextResponse.json({ error: 'Este ejercicio no pertenece a tu rutina' }, { status: 403 });
  }

  const registros = await RegistroCumplimiento.findAll({
    where: { id_rutina_ejercicio: idEjercicio },
    order: [['fecha', 'DESC']],
  });
  return NextResponse.json(registros);
}

export async function POST(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { id_rutina_ejercicio, completado, series_realizadas, repeticiones_realizadas, peso_usado_kg, observaciones } =
    await request.json();

  if (!id_rutina_ejercicio) {
    return NextResponse.json({ error: 'id_rutina_ejercicio es obligatorio' }, { status: 400 });
  }

  const ejercicio = await ejercicioDeLaRutinaActivaDelCliente(id_rutina_ejercicio, payload.id_cliente);
  if (!ejercicio) {
    return NextResponse.json({ error: 'Este ejercicio no pertenece a tu rutina activa' }, { status: 403 });
  }

  const registro = await RegistroCumplimiento.create({
    id_rutina_ejercicio,
    completado: completado ?? true,
    series_realizadas: series_realizadas ?? null,
    repeticiones_realizadas: repeticiones_realizadas ?? null,
    peso_usado_kg: peso_usado_kg ?? null,
    observaciones: observaciones || null,
  });

  return NextResponse.json(registro, { status: 201 });
}
