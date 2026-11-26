import { NextResponse } from 'next/server';
import { Op } from 'sequelize';
import { JornadaCaja } from '@/lib/db/models';
import { listarPaginado } from '@/lib/db/listarPaginado';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';

const FECHA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
// America/La_Paz no tiene horario de verano: UTC-4 todo el año.
const OFFSET_LA_PAZ = '-04:00';

/**
 * Filtros del historial, compartidos sin cambios entre este GET y
 * `export.csv` (Tarea 10), para que ambos interpreten desde/hasta/
 * responsable/estado exactamente igual. `hasta` incluye todo ese día
 * (fecha_apertura es timestamptz, no una fecha pura) **en hora Bolivia**,
 * no en la zona del servidor (Vercel corre en UTC). `desde`/`hasta`
 * inválidos o `responsable` no numérico no deben llegar a Postgres como
 * un valor roto (eso da 500) — un filtro que no se puede interpretar
 * simplemente no matchea nada, devuelve `{ data: [] }` en vez de romper.
 */
export function construirFiltrosHistorial(searchParams) {
  const where = {};
  const estado = searchParams.get('estado');
  const responsable = searchParams.get('responsable');
  const desde = searchParams.get('desde');
  const hasta = searchParams.get('hasta');

  if (estado) where.estado = estado;

  if (responsable) {
    // Un id no numérico nunca puede coincidir con una PK real — se usa un
    // id imposible (-1) en vez de dejar pasar el string roto a Postgres.
    where.id_personal_apertura = /^\d+$/.test(responsable) ? Number(responsable) : -1;
  }

  if (desde || hasta) {
    const desdeValida = !desde || FECHA_VALIDA.test(desde);
    const hastaValida = !hasta || FECHA_VALIDA.test(hasta);
    if (!desdeValida || !hastaValida) {
      // Mismo truco: una fecha que no se puede interpretar no filtra nada
      // en vez de romper con un 500 de Postgres (Invalid Date).
      where.id_jornada = -1;
    } else {
      where.fecha_apertura = {};
      if (desde) where.fecha_apertura[Op.gte] = new Date(`${desde}T00:00:00.000${OFFSET_LA_PAZ}`);
      if (hasta) where.fecha_apertura[Op.lte] = new Date(`${hasta}T23:59:59.999${OFFSET_LA_PAZ}`);
    }
  }

  return where;
}

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const resultado = await listarPaginado(JornadaCaja, {
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    where: construirFiltrosHistorial(searchParams),
    order: [['fecha_apertura', 'DESC']],
  });

  return NextResponse.json({
    ...resultado,
    data: resultado.data.map((jornada) => ({
      ...jornada.toJSON(),
      diferencia_cero: jornada.estado === 'CERRADA' ? Number(jornada.diferencia) === 0 : null,
    })),
  });
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'RECEPCION']);
  if (prohibido) return prohibido;

  const body = await request.json();
  const { saldo_inicial_efectivo, observaciones } = body;

  if (saldo_inicial_efectivo === undefined || Number(saldo_inicial_efectivo) < 0) {
    return NextResponse.json({ error: 'El saldo inicial es obligatorio y no puede ser negativo' }, { status: 400 });
  }

  try {
    const jornada = await JornadaCaja.create({
      estado: 'ABIERTA',
      id_personal_apertura: payload.id_personal,
      saldo_inicial_efectivo,
      observaciones: observaciones || null,
    });
    return NextResponse.json(jornada, { status: 201 });
  } catch (err) {
    return respuestaErrorDb(err, 'Ya hay una jornada abierta: debe cerrarse antes de abrir otra');
  }
}
