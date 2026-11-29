import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { Pago, RegistroMembresia, JornadaCaja } from '@/lib/db/models';
import { listarPagosAgrupados } from '@/lib/db/listarPagosAgrupados';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';
import { CANALES_COBRO } from '@/lib/canalesCobro';
import sequelize from '@/lib/db/sequelize';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'pagos', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q');
  const idJornada = searchParams.get('id_jornada');

  const resultado = await listarPagosAgrupados({
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    q,
    idJornada,
  });
  return NextResponse.json(resultado);
}

function validarLinea(linea) {
  if (!linea || !(Number(linea.monto) > 0)) {
    return 'Cada línea necesita un monto mayor a 0';
  }
  if (!CANALES_COBRO.includes(linea.canal_cobro)) {
    return 'Canal de cobro inválido';
  }
  return null;
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'pagos', 'crear');
  if (prohibido) return prohibido;

  const body = await request.json();
  const { id_registro, monto, canal_cobro, observaciones, lineas } = body;

  if (!id_registro) {
    return NextResponse.json({ error: 'La inscripción es obligatoria' }, { status: 400 });
  }

  // Pago mixto: varias líneas {canal_cobro, monto} que comparten un mismo
  // id_grupo_pago (ver arena_gym_schema.sql). El total nunca se recibe del
  // frontend: se valida y se suma línea por línea en el servidor.
  if (lineas !== undefined) {
    if (!Array.isArray(lineas) || lineas.length < 2) {
      return NextResponse.json({ error: 'Un pago mixto necesita al menos 2 líneas' }, { status: 400 });
    }
    for (const linea of lineas) {
      const error = validarLinea(linea);
      if (error) {
        return NextResponse.json({ error }, { status: 400 });
      }
    }
  } else {
    if (monto === undefined || monto === null) {
      return NextResponse.json({ error: 'El monto es obligatorio' }, { status: 400 });
    }
    if (!(Number(monto) > 0)) {
      return NextResponse.json({ error: 'El monto debe ser mayor a 0' }, { status: 400 });
    }
    if (!CANALES_COBRO.includes(canal_cobro)) {
      return NextResponse.json({ error: 'Canal de cobro inválido' }, { status: 400 });
    }
  }

  const registro = await RegistroMembresia.findByPk(id_registro);
  if (!registro || registro.anulado) {
    return NextResponse.json({ error: 'La inscripción no existe o está anulada' }, { status: 404 });
  }

  const jornadaAbierta = await JornadaCaja.findOne({ where: { estado: 'ABIERTA' } });
  if (!jornadaAbierta) {
    return NextResponse.json({ error: 'No hay una jornada de caja abierta' }, { status: 409 });
  }

  try {
    if (lineas !== undefined) {
      const idGrupoPago = randomUUID();
      const pagos = await sequelize.transaction(async (t) =>
        Pago.bulkCreate(
          lineas.map((linea) => ({
            id_registro,
            id_jornada: jornadaAbierta.id_jornada,
            id_grupo_pago: idGrupoPago,
            monto: linea.monto,
            canal_cobro: linea.canal_cobro,
            id_personal: payload.id_personal,
            observaciones: observaciones || null,
            anulado: false,
          })),
          { transaction: t, returning: true }
        )
      );
      return NextResponse.json({ id_grupo_pago: idGrupoPago, pagos }, { status: 201 });
    }

    const pago = await Pago.create({
      id_registro,
      id_jornada: jornadaAbierta.id_jornada,
      monto,
      canal_cobro,
      id_personal: payload.id_personal,
      observaciones: observaciones || null,
      anulado: false,
    });
    return NextResponse.json(pago, { status: 201 });
  } catch (err) {
    return respuestaErrorDb(err, 'No se pudo registrar el pago');
  }
}
