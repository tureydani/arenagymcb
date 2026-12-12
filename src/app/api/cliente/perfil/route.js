import { NextResponse } from 'next/server';
import { Cliente, VMembresiasVigentes } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const cliente = await Cliente.findByPk(payload.id_cliente);
  const vigente = await VMembresiasVigentes.findOne({ where: { id_cliente: payload.id_cliente } });

  return NextResponse.json({
    cliente: {
      id_cliente: cliente.id_cliente,
      nombre: cliente.nombre,
      apellido: cliente.apellido,
      telefono: cliente.telefono,
      email: cliente.email,
      foto_perfil_url: cliente.foto_perfil_url,
      fecha_nacimiento: cliente.fecha_nacimiento,
    },
    membresia_activa: vigente
      ? {
          id_registro: vigente.id_registro,
          plan: vigente.plan,
          fecha_inicio: vigente.fecha_inicio,
          fecha_fin: vigente.fecha_fin,
          dias_restantes: Number(vigente.dias_restantes),
          limite_asistencias:
            vigente.limite_asistencias === null ? null : Number(vigente.limite_asistencias),
          asistencias_usadas: Number(vigente.asistencias_usadas),
        }
      : null,
    consentimiento: {
      vigente: !!cliente.consentimiento_at && !cliente.consentimiento_revocado_at,
      version_aceptada: cliente.consentimiento_version,
    },
  });
}

// Solo estos 3 campos pueden cambiarse desde la app: destructurarlos antes de
// llamar a .update() evita que cualquier otro campo del body (p. ej. activo,
// o password_hash si alguien lo inyecta) tenga efecto, sin importar lo que
// el cliente mande.
export async function PATCH(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { telefono, email, foto_perfil_url } = await request.json();
  const cliente = await Cliente.findByPk(payload.id_cliente);

  await cliente.update({
    ...(telefono !== undefined && { telefono }),
    ...(email !== undefined && { email }),
    ...(foto_perfil_url !== undefined && { foto_perfil_url }),
  });

  return NextResponse.json(cliente);
}
