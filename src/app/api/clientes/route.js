import { NextResponse } from 'next/server';
import { Cliente } from '@/lib/db/models';
import { listarPaginado } from '@/lib/db/listarPaginado';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';

function esMayorDeEdad(fechaNacimiento) {
  const hoy = new Date();
  const nacimiento = new Date(fechaNacimiento);
  const edad = hoy.getFullYear() - nacimiento.getFullYear();
  const aunNoCumplio =
    hoy.getMonth() < nacimiento.getMonth() ||
    (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() < nacimiento.getDate());
  return aunNoCumplio ? edad - 1 >= 18 : edad >= 18;
}

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'clientes', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const resultado = await listarPaginado(Cliente, {
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    q: searchParams.get('q'),
    camposBusqueda: ['nombre', 'apellido', 'telefono'],
  });

  // ENTRENADOR (sin ADMIN/RECEPCION) solo necesita identificar al cliente y
  // saber si puede evaluarlo — nunca teléfono, email, fecha de nacimiento ni
  // nada de pagos (spec apkarenagym §4.2).
  const roles = payload.roles || [];
  const soloEntrenador = roles.includes('ENTRENADOR') && !roles.includes('ADMIN') && !roles.includes('RECEPCION');
  if (soloEntrenador) {
    resultado.data = resultado.data.map((c) => ({
      id_cliente: c.id_cliente,
      nombre: c.nombre,
      apellido: c.apellido,
      foto_perfil_url: c.foto_perfil_url,
      activo: c.activo,
      consentimiento_vigente: !!c.consentimiento_at && !c.consentimiento_revocado_at,
    }));
  }

  return NextResponse.json(resultado);
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'clientes', 'crear');
  if (prohibido) return prohibido;

  const body = await request.json();
  const { nombre, apellido, telefono, email, fecha_nacimiento } = body;

  if (!nombre || !apellido || !telefono || !fecha_nacimiento) {
    return NextResponse.json({ error: 'Faltan campos obligatorios' }, { status: 400 });
  }

  if (!esMayorDeEdad(fecha_nacimiento)) {
    return NextResponse.json({ error: 'El cliente debe ser mayor de edad' }, { status: 400 });
  }

  const codigo_activacion = String(Math.floor(100000 + Math.random() * 900000));
  const codigo_activacion_expira = new Date(Date.now() + 15 * 60_000);

  try {
    const cliente = await Cliente.create({
      nombre,
      apellido,
      telefono,
      email: email || null,
      fecha_nacimiento,
      activo: true,
      registrado_por: payload.id_personal,
      codigo_activacion,
      codigo_activacion_expira,
    });
    const clienteJson = (await Cliente.unscoped().findByPk(cliente.id_cliente)).toJSON();
    delete clienteJson.password_hash;
    delete clienteJson.fcm_token;
    delete clienteJson.intentos_fallidos;
    delete clienteJson.bloqueado_hasta;
    return NextResponse.json(clienteJson, { status: 201 });
  } catch (err) {
    return respuestaErrorDb(err, 'Ya existe un cliente activo con ese teléfono o email');
  }
}
