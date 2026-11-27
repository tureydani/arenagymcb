import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { Cliente } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

const INTENTOS_MAXIMOS = 5;
const BLOQUEO_MINUTOS = 15;

export async function POST(request) {
  const { telefono, password } = await request.json();

  if (!telefono || !password) {
    return NextResponse.json({ error: 'Teléfono y contraseña son obligatorios' }, { status: 400 });
  }

  const cliente = await Cliente.unscoped().findOne({ where: { telefono, activo: true } });

  if (cliente?.bloqueado_hasta && cliente.bloqueado_hasta > new Date()) {
    const minutosRestantes = Math.ceil((cliente.bloqueado_hasta.getTime() - Date.now()) / 60_000);
    return NextResponse.json(
      { error: `Cuenta bloqueada temporalmente. Intenta de nuevo en ${minutosRestantes} minutos.` },
      { status: 423 }
    );
  }

  const valido = cliente?.password_hash && (await bcrypt.compare(password, cliente.password_hash));
  if (!valido) {
    if (cliente) {
      const intentos = cliente.intentos_fallidos + 1;
      await cliente.update({
        intentos_fallidos: intentos >= INTENTOS_MAXIMOS ? 0 : intentos,
        bloqueado_hasta: intentos >= INTENTOS_MAXIMOS ? new Date(Date.now() + BLOQUEO_MINUTOS * 60_000) : cliente.bloqueado_hasta,
      });
    }
    return NextResponse.json({ error: 'Teléfono o contraseña incorrectos' }, { status: 401 });
  }

  await cliente.update({ intentos_fallidos: 0, ultimo_acceso: new Date() });
  const token = await firmarTokenCliente(cliente);

  return NextResponse.json({
    token,
    cliente: {
      id_cliente: cliente.id_cliente,
      nombre: cliente.nombre,
      apellido: cliente.apellido,
      telefono: cliente.telefono,
      email: cliente.email,
      foto_perfil_url: cliente.foto_perfil_url,
    },
  });
}
