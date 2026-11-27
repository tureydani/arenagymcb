import { SignJWT, jwtVerify } from 'jose';

// jose (no jsonwebtoken) porque este módulo lo usa proxy.ts, que corre en
// el Edge Runtime (sin las APIs de Node que jsonwebtoken necesita). Mismo
// patrón que personalAuth.js, pero con secreto y claim propios: un token de
// cliente nunca debe ser aceptado por verificarAuthPersonal, ni viceversa.
const secret = () => new TextEncoder().encode(process.env.CLIENTE_JWT_SECRET);

export async function firmarTokenCliente(cliente) {
  return new SignJWT({
    id_cliente: cliente.id_cliente,
    nombre: cliente.nombre,
    apellido: cliente.apellido,
    telefono: cliente.telefono,
    rol: 'CLIENTE',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(secret());
}

export async function verificarAuthCliente(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, secret());
    if (payload.rol !== 'CLIENTE') return null;
    return payload;
  } catch {
    return null;
  }
}
