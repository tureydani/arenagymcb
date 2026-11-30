import { NextResponse } from 'next/server';
import { listarAuditoria } from '@/lib/db/listarAuditoria';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'auditoria', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  // ADMIN gana si el token tiene ambos roles (misma convención que
  // rolPrincipal() en permisos.js): solo con ADMIN se respeta el filtro
  // ?usuario= que llega del cliente. Sin ADMIN, el id_personal del propio
  // token manda siempre, sin importar qué venga en la query string: es la
  // única barrera entre "RECEPCION ve sus propias anulaciones" y
  // "RECEPCION ve las de cualquiera".
  const esAdmin = (payload.roles || []).includes('ADMIN');

  // Defensa en profundidad: hoy el servidor siempre firma un id_personal
  // real (la PK de la tabla personal) en el JWT, así que esto no debería
  // ocurrir nunca. Pero si algún día faltara para un llamante no-ADMIN,
  // rechazar explícitamente en vez de dejar que listarAuditoria reciba
  // idPersonal: null, lo que no aplicaría ningún filtro por personal y
  // expondría todas las filas a ese llamante.
  if (!esAdmin && payload.id_personal == null) {
    return NextResponse.json(
      { error: 'No tiene permiso para realizar esta acción' },
      { status: 403 }
    );
  }

  const resultado = await listarAuditoria({
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    idPersonal: esAdmin ? searchParams.get('usuario') : payload.id_personal,
    entidad: searchParams.get('entidad'),
    desde: searchParams.get('desde'),
    hasta: searchParams.get('hasta'),
    idJornada: searchParams.get('id_jornada'),
  });
  return NextResponse.json(resultado);
}
