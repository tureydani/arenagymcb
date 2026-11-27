import { NextResponse } from 'next/server';
import { PropuestaRutina } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';
import { asignarRutina } from '@/lib/db/asignarRutina';

const DECISIONES = ['ACEPTAR', 'MODIFICAR', 'RECHAZAR'];
const ESTADO_POR_DECISION = { ACEPTAR: 'ACEPTADA', MODIFICAR: 'MODIFICADA', RECHAZAR: 'RECHAZADA' };

export async function PATCH(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'ENTRENADOR']);
  if (prohibido) return prohibido;

  const { id } = await params;
  const { decision, motivo_rechazo, cumple_rubrica, puntaje_rubrica, ejercicios } = await request.json();

  if (!DECISIONES.includes(decision)) {
    return NextResponse.json({ error: 'decision debe ser ACEPTAR, MODIFICAR o RECHAZAR' }, { status: 400 });
  }
  if (decision === 'RECHAZAR' && !motivo_rechazo?.trim()) {
    return NextResponse.json({ error: 'motivo_rechazo es obligatorio al rechazar' }, { status: 400 });
  }
  if (decision === 'MODIFICAR' && (!Array.isArray(ejercicios) || ejercicios.length === 0)) {
    return NextResponse.json({ error: 'Debes enviar los ejercicios modificados' }, { status: 400 });
  }

  const propuesta = await PropuestaRutina.findByPk(id);
  if (!propuesta) {
    return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  }

  try {
    await propuesta.update({
      estado: ESTADO_POR_DECISION[decision],
      motivo_rechazo: decision === 'RECHAZAR' ? motivo_rechazo : null,
      id_revisor: payload.id_personal,
      fecha_revision: new Date(),
      cumple_rubrica: cumple_rubrica ?? null,
      puntaje_rubrica: puntaje_rubrica ?? null,
    });

    if (decision === 'RECHAZAR') {
      return NextResponse.json(propuesta);
    }

    const ejerciciosParaAsignar = decision === 'ACEPTAR' ? propuesta.respuesta_ia.ejercicios : ejercicios;

    const rutina = await asignarRutina({
      id_cliente: propuesta.id_cliente,
      id_entrenador: payload.id_personal,
      nombre: `Rutina IA — propuesta ${propuesta.id_propuesta}`,
      ejercicios: ejerciciosParaAsignar,
      origen: 'IA_REVISADA',
      id_propuesta: propuesta.id_propuesta,
    });

    return NextResponse.json({ propuesta, rutina });
  } catch (err) {
    return respuestaErrorDb(err, 'No se pudo revisar la propuesta');
  }
}
