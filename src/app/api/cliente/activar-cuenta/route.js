import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { Cliente } from '@/lib/db/models';

const MENSAJE_GENERICO = { error: 'Código inválido o vencido' };

// Mismo mensaje y status para todo caso de fallo (teléfono inexistente, ya
// activado, código equivocado o vencido) a propósito: no permite deducir
// cuál de los casos ocurrió (spec §5.4, endurecimiento sobre el documento
// del PG, que no pedía código).
export async function POST(request) {
  const { telefono, codigo, password } = await request.json();

  if (!telefono || !codigo || !password) {
    return NextResponse.json({ error: 'Teléfono, código y contraseña son obligatorios' }, { status: 400 });
  }

  const cliente = await Cliente.unscoped().findOne({ where: { telefono } });

  const invalido =
    !cliente ||
    cliente.password_hash ||
    cliente.codigo_activacion !== codigo ||
    !cliente.codigo_activacion_expira ||
    cliente.codigo_activacion_expira < new Date();

  if (invalido) {
    return NextResponse.json(MENSAJE_GENERICO, { status: 422 });
  }

  await cliente.update({
    password_hash: await bcrypt.hash(password, 10),
    codigo_activacion: null,
    codigo_activacion_expira: null,
  });

  return NextResponse.json({ message: 'Cuenta activada correctamente.' });
}
