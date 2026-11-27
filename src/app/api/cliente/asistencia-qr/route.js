import { NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

const EXPIRA_SEGUNDOS = 120;
const secret = () => new TextEncoder().encode(process.env.QR_ASISTENCIA_SECRET);

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const token = await new SignJWT({ id_cliente: payload.id_cliente })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${EXPIRA_SEGUNDOS}s`)
    .sign(secret());

  return NextResponse.json({ token, expiraEnSegundos: EXPIRA_SEGUNDOS });
}
