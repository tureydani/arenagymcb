import { NextResponse } from 'next/server';
import { Cliente } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';
import { VERSION_ACTUAL_CONSENTIMIENTO, TEXTO_CONSENTIMIENTO } from '@/lib/consentimiento';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const cliente = await Cliente.findByPk(payload.id_cliente);
  const vigente = !!cliente.consentimiento_at && !cliente.consentimiento_revocado_at;

  return NextResponse.json({
    vigente,
    version_aceptada: cliente.consentimiento_version,
    aceptado_at: cliente.consentimiento_at,
    revocado_at: cliente.consentimiento_revocado_at,
    version_actual: VERSION_ACTUAL_CONSENTIMIENTO,
    texto: TEXTO_CONSENTIMIENTO,
  });
}

export async function POST(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { version } = await request.json();
  if (version !== VERSION_ACTUAL_CONSENTIMIENTO) {
    return NextResponse.json({ error: 'La versión del consentimiento no es la vigente' }, { status: 422 });
  }

  const cliente = await Cliente.findByPk(payload.id_cliente);
  await cliente.update({
    consentimiento_at: new Date(),
    consentimiento_version: version,
    consentimiento_revocado_at: null,
  });

  return NextResponse.json({ vigente: true, version_aceptada: version, aceptado_at: cliente.consentimiento_at });
}
