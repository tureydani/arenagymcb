import { NextResponse } from 'next/server';
import { PropuestaRutina, Evaluacion, Maquina, Cliente, Personal } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';
import { proponerRutina } from '@/lib/gemini/proponerRutina';

const CAMPOS_MEDIDA = ['peso_kg', 'altura_cm', 'pecho_cm', 'cintura_cm', 'cadera_cm', 'brazo_cm', 'muslo_cm'];

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'ENTRENADOR']);
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const idCliente = searchParams.get('id_cliente');
  const estado = searchParams.get('estado');

  const propuestas = await PropuestaRutina.findAll({
    where: {
      ...(idCliente && { id_cliente: idCliente }),
      ...(estado && { estado }),
    },
    order: [['fecha_solicitud', 'DESC']],
    include: [
      { model: Cliente, as: 'cliente', attributes: ['nombre', 'apellido'] },
      { model: Personal, as: 'solicitante', attributes: ['nombre', 'apellido'] },
    ],
  });
  return NextResponse.json(propuestas);
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'ENTRENADOR']);
  if (prohibido) return prohibido;

  const { id_evaluacion } = await request.json();
  if (!id_evaluacion) {
    return NextResponse.json({ error: 'id_evaluacion es obligatorio' }, { status: 400 });
  }

  const evaluacion = await Evaluacion.findByPk(id_evaluacion);
  if (!evaluacion) {
    return NextResponse.json({ error: 'Evaluación no encontrada' }, { status: 404 });
  }

  // Perfil SIN identificación (RNF-14/16): solo lo físico, nunca
  // nombre/apellido/CI/telefono/email/id_cliente ni el texto libre de
  // restricciones (dato sensible que nunca sale hacia Gemini).
  const perfilEnviado = { enfoque: evaluacion.enfoque, dias_disponibles: evaluacion.dias_disponibles, minutos_por_sesion: evaluacion.minutos_por_sesion };
  for (const campo of CAMPOS_MEDIDA) {
    if (evaluacion[campo] != null) perfilEnviado[campo] = evaluacion[campo];
  }

  const catalogo = await Maquina.findAll({ where: { activo: true, operativa: true }, attributes: ['id_maquina', 'nombre', 'grupo_muscular'] });
  const resultado = await proponerRutina(perfilEnviado, catalogo.map((m) => m.toJSON()));
  const modelo_ia = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

  try {
    const propuesta = await PropuestaRutina.create({
      id_cliente: evaluacion.id_cliente,
      id_evaluacion,
      id_solicitante: payload.id_personal,
      estado: resultado.valido ? 'PENDIENTE' : 'ERROR_IA',
      perfil_enviado: perfilEnviado,
      respuesta_ia: resultado.valido ? resultado.rutina : { error: resultado.error },
      modelo_ia,
    });
    return NextResponse.json(propuesta, { status: 201 });
  } catch (err) {
    // El trigger trg_prop_consent (fn_exigir_consentimiento) rechaza el
    // INSERT si el cliente no tiene consentimiento vigente; respuestaErrorDb
    // ya traduce ese RAISE EXCEPTION a 422 con el mensaje original.
    return respuestaErrorDb(err, 'No se pudo registrar la propuesta de rutina');
  }
}
