import { NextResponse } from 'next/server';
import { Cliente, Evaluacion, Meta, Rutina } from '@/lib/db/models';
import { verificarAuthPersonal, exigirRol } from '@/lib/auth/personalAuth';

// Ficha del entrenador: evita encadenar 4 llamadas desde la app para armar
// la vista de resumen de un cliente.
export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirRol(payload, ['ADMIN', 'ENTRENADOR']);
  if (prohibido) return prohibido;

  const { id } = await params;

  const [cliente, ultima_evaluacion, metas_activas, rutina_activa] = await Promise.all([
    Cliente.findByPk(id),
    Evaluacion.findOne({ where: { id_cliente: id }, order: [['fecha', 'DESC']] }),
    Meta.findAll({ where: { id_cliente: id, estado: 'ACTIVA' } }),
    Rutina.findOne({ where: { id_cliente: id, estado: 'ACTIVA' } }),
  ]);

  if (!cliente) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  return NextResponse.json({
    ultima_evaluacion,
    metas_activas,
    rutina_activa,
    consentimiento_vigente: !!cliente.consentimiento_at && !cliente.consentimiento_revocado_at,
  });
}
