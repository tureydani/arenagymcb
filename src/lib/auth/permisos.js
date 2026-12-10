// Fuente única de verdad de RBAC: qué rol puede ver/crear/editar/anular cada
// módulo. La usan tanto el cliente (sidebar, guard de rutas, botones) como
// el servidor (API routes, vía exigirPermiso en personalAuth.js). Por eso
// este archivo no importa nada de 'next/server' ni de Node.

export const ADMIN = 'ADMIN';
export const RECEPCION = 'RECEPCION';
export const ENTRENADOR = 'ENTRENADOR';

export const PERMISOS = {
  clientes: {
    ver: [ADMIN, RECEPCION, ENTRENADOR],
    crear: [ADMIN, RECEPCION],
    editar: [ADMIN, RECEPCION],
    // El consentimiento informado lo puede otorgar/revocar cualquier rol que
    // trata con el cliente, porque el entrenador lo necesita vigente para
    // poder crear evaluaciones (lo exige un trigger de la base de datos).
    consentimiento: [ADMIN, RECEPCION, ENTRENADOR],
  },
  personal: { ver: [ADMIN], crear: [ADMIN], editar: [ADMIN] },
  membresias: { ver: [ADMIN, RECEPCION], crear: [ADMIN], editar: [ADMIN] },
  inscripciones: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
  caja: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], cerrar: [ADMIN, RECEPCION], anular: [ADMIN] },
  pagos: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
  ventas: { ver: [ADMIN, RECEPCION], crear: [ADMIN, RECEPCION], anular: [ADMIN, RECEPCION] },
  asistencias: { ver: [ADMIN, RECEPCION, ENTRENADOR], crear: [ADMIN, RECEPCION], anular: [ADMIN] },
  evaluaciones: { ver: [ADMIN, ENTRENADOR], crear: [ADMIN, ENTRENADOR] },
  metas: { ver: [ADMIN, ENTRENADOR], crear: [ADMIN, ENTRENADOR], editar: [ADMIN, ENTRENADOR] },
  rutinas: { ver: [ADMIN, ENTRENADOR], crear: [ADMIN, ENTRENADOR], editar: [ADMIN, ENTRENADOR] },
  cumplimiento: { ver: [ADMIN, ENTRENADOR], crear: [ADMIN, ENTRENADOR], editar: [ADMIN, ENTRENADOR] },
  productos: { ver: [ADMIN, RECEPCION], crear: [ADMIN], editar: [ADMIN] },
  maquinas: { ver: [ADMIN, ENTRENADOR], crear: [ADMIN], editar: [ADMIN] },
  auditoria: { ver: [ADMIN, RECEPCION] },
  atencion: { ver: [ADMIN, RECEPCION], tomar: [ADMIN, RECEPCION], responder: [ADMIN, RECEPCION] },
};

export function tienePermiso(roles, modulo, accion) {
  const permitidos = PERMISOS[modulo]?.[accion] || [];
  return (roles || []).some((rol) => permitidos.includes(rol));
}

// Prefijos de ruta -> módulo, para el guard de DashboardShell. Se evalúa en
// orden y se usa el primer prefijo que calce; '/dashboard' a secas (Inicio)
// no tiene módulo y siempre está permitido.
const MODULO_POR_RUTA = [
  { prefijo: '/dashboard/clientes', modulo: 'clientes' },
  { prefijo: '/dashboard/personal', modulo: 'personal' },
  { prefijo: '/dashboard/membresias', modulo: 'membresias' },
  { prefijo: '/dashboard/registro-membresias', modulo: 'inscripciones' },
  { prefijo: '/dashboard/jornadas-caja', modulo: 'caja' },
  { prefijo: '/dashboard/pagos', modulo: 'pagos' },
  { prefijo: '/dashboard/ventas', modulo: 'ventas' },
  { prefijo: '/dashboard/asistencias', modulo: 'asistencias' },
  { prefijo: '/dashboard/evaluaciones', modulo: 'evaluaciones' },
  { prefijo: '/dashboard/metas', modulo: 'metas' },
  { prefijo: '/dashboard/rutinas', modulo: 'rutinas' },
  { prefijo: '/dashboard/cumplimiento', modulo: 'cumplimiento' },
  { prefijo: '/dashboard/productos', modulo: 'productos' },
  { prefijo: '/dashboard/maquinas', modulo: 'maquinas' },
  { prefijo: '/dashboard/auditoria', modulo: 'auditoria' },
  { prefijo: '/dashboard/atencion-cliente', modulo: 'atencion' },
];

export function moduloDeRuta(pathname) {
  const match = MODULO_POR_RUTA.find((m) => pathname.startsWith(m.prefijo));
  return match ? match.modulo : null;
}

// Plantillas de sidebar, literales por rol (grupos y orden tal como se
// definieron para cada rol). rolPrincipal elige cuál mostrar si el usuario
// tiene varios roles asignados.
export const SIDEBAR_POR_ROL = {
  [ADMIN]: [
    { titulo: 'GENERAL', items: [{ href: '/dashboard', label: 'Inicio' }] },
    {
      titulo: 'GESTIÓN',
      items: [
        { href: '/dashboard/clientes', label: 'Clientes' },
        { href: '/dashboard/personal', label: 'Personal' },
        { href: '/dashboard/membresias', label: 'Membresías' },
        { href: '/dashboard/registro-membresias', label: 'Inscripciones' },
      ],
    },
    {
      titulo: 'FINANZAS Y OPERACIONES',
      items: [
        { href: '/dashboard/jornadas-caja', label: 'Caja' },
        { href: '/dashboard/pagos', label: 'Pagos' },
        { href: '/dashboard/ventas', label: 'Ventas' },
        { href: '/dashboard/productos', label: 'Productos' },
        { href: '/dashboard/auditoria', label: 'Auditoría' },
        { href: '/dashboard/atencion-cliente', label: 'Atención al cliente' },
      ],
    },
    {
      titulo: 'SEGUIMIENTO FÍSICO',
      items: [
        { href: '/dashboard/asistencias', label: 'Asistencias' },
        { href: '/dashboard/evaluaciones', label: 'Evaluaciones' },
        { href: '/dashboard/metas', label: 'Metas' },
        { href: '/dashboard/rutinas', label: 'Rutinas' },
        { href: '/dashboard/cumplimiento', label: 'Cumplimiento' },
        { href: '/dashboard/maquinas', label: 'Máquinas' },
      ],
    },
  ],
  [RECEPCION]: [
    { titulo: 'GENERAL', items: [{ href: '/dashboard', label: 'Inicio' }] },
    {
      titulo: 'ATENCIÓN AL CLIENTE',
      items: [
        { href: '/dashboard/atencion-cliente', label: 'Atención al cliente' },
        { href: '/dashboard/clientes', label: 'Clientes' },
        { href: '/dashboard/membresias', label: 'Membresías' },
        { href: '/dashboard/registro-membresias', label: 'Inscripciones' },
        { href: '/dashboard/asistencias', label: 'Asistencias' },
      ],
    },
    {
      titulo: 'OPERACIONES',
      items: [
        { href: '/dashboard/jornadas-caja', label: 'Caja' },
        { href: '/dashboard/pagos', label: 'Pagos' },
        { href: '/dashboard/ventas', label: 'Ventas' },
        { href: '/dashboard/productos', label: 'Productos' },
        { href: '/dashboard/auditoria', label: 'Auditoría' },
      ],
    },
  ],
  [ENTRENADOR]: [
    { titulo: 'GENERAL', items: [{ href: '/dashboard', label: 'Inicio' }] },
    {
      titulo: 'CLIENTES',
      items: [
        { href: '/dashboard/clientes', label: 'Clientes' },
        { href: '/dashboard/asistencias', label: 'Asistencias' },
      ],
    },
    {
      titulo: 'SEGUIMIENTO FÍSICO',
      items: [
        { href: '/dashboard/evaluaciones', label: 'Evaluaciones' },
        { href: '/dashboard/metas', label: 'Metas' },
        { href: '/dashboard/rutinas', label: 'Rutinas' },
        { href: '/dashboard/cumplimiento', label: 'Cumplimiento' },
        { href: '/dashboard/maquinas', label: 'Máquinas' },
      ],
    },
  ],
};

const JERARQUIA_ROLES = [ADMIN, RECEPCION, ENTRENADOR];

export function rolPrincipal(roles) {
  return JERARQUIA_ROLES.find((rol) => roles?.includes(rol)) || null;
}
