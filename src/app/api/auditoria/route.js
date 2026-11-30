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
