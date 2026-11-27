import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { crearAsistencia, ErrorAsistencia } from '@/lib/db/crearAsistencia';

const secret = () => new TextEncoder().encode(process.env.QR_ASISTENCIA_SECRET);

// Lo usa el Recepcionista desde el panel web al escanear el QR del cliente
// (GA-08). Delega en crearAsistencia, la misma lógica que usa el registro
// manual: no la duplica ni la bypassea.
export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'asistencias', 'crear');
  if (prohibido) return prohibido;

  const { token } = await request.json();
  if (!token) {
    return NextResponse.json({ error: 'El token del QR es obligatorio' }, { status: 400 });
  }

  let qr;
  try {
    ({ payload: qr } = await jwtVerify(token, secret()));
  } catch (err) {
    if (err.code === 'ERR_JWT_EXPIRED') {
      return NextResponse.json({ error: 'QR expirado, pide que lo vuelva a generar' }, { status: 410 });
    }
    return NextResponse.json({ error: 'QR inválido' }, { status: 400 });
  }

  try {
    const asistencia = await crearAsistencia({
      id_cliente: qr.id_cliente,
      metodo: 'QR',
      id_personal: payload.id_personal,
    });
    return NextResponse.json(asistencia, { status: 201 });
  } catch (err) {
    if (err instanceof ErrorAsistencia) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
