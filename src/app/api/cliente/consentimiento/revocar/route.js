import { NextResponse } from 'next/server';
import { Cliente } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

// No limpia consentimiento_at (queda como historial de cuándo se otorgó por
// última vez), igual que el lado staff en PATCH /api/clientes/[id]/consentimiento.
export async function POST(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const cliente = await Cliente.findByPk(payload.id_cliente);
  const vigente = cliente.consentimiento_at && !cliente.consentimiento_revocado_at;
  if (!vigente) {
    return NextResponse.json({ error: 'No tienes un consentimiento vigente para revocar' }, { status: 409 });
  }

  await cliente.update({ consentimiento_revocado_at: new Date() });
  return NextResponse.json({ vigente: false, revocado_at: cliente.consentimiento_revocado_at });
}
