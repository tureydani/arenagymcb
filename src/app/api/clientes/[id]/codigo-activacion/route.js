import { NextResponse } from 'next/server';
import { Cliente } from '@/lib/db/models';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function GET(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'clientes', 'editar');
  if (prohibido) return prohibido;

  const { id } = await params;
  const cliente = await Cliente.unscoped().findByPk(id);
  if (!cliente) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  if (cliente.password_hash) {
    return NextResponse.json({ activada: true, codigo_activacion: null, codigo_activacion_expira: null });
  }

  return NextResponse.json({
    activada: false,
    codigo_activacion: cliente.codigo_activacion ?? null,
    codigo_activacion_expira: cliente.codigo_activacion_expira ?? null,
  });
}

export async function POST(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'clientes', 'editar');
  if (prohibido) return prohibido;

  const { id } = await params;
  const cliente = await Cliente.unscoped().findByPk(id);
  if (!cliente) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  if (cliente.password_hash) {
    return NextResponse.json({ error: 'La cuenta ya fue activada' }, { status: 409 });
  }

  const codigo_activacion = String(Math.floor(100000 + Math.random() * 900000));
  const codigo_activacion_expira = new Date(Date.now() + 15 * 60_000);
  await cliente.update({ codigo_activacion, codigo_activacion_expira });

  return NextResponse.json({ activada: false, codigo_activacion, codigo_activacion_expira });
}
