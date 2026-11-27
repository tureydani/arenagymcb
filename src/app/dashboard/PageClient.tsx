'use client';

import Link from 'next/link';
import { usePersonal } from './DashboardShell';
import { ADMIN, RECEPCION, ENTRENADOR } from '@/lib/auth/permisos';

const ACCESOS_POR_ROL: Record<string, { href: string; label: string }[]> = {
  [ADMIN]: [
    { href: '/dashboard/clientes', label: 'Clientes' },
    { href: '/dashboard/personal', label: 'Personal' },
    { href: '/dashboard/registro-membresias', label: 'Nueva inscripción' },
    { href: '/dashboard/pagos', label: 'Pagos' },
    { href: '/dashboard/jornadas-caja', label: 'Caja' },
  ],
  [RECEPCION]: [
    { href: '/dashboard/clientes', label: 'Registrar cliente' },
    { href: '/dashboard/registro-membresias', label: 'Nueva inscripción' },
    { href: '/dashboard/pagos', label: 'Registrar pago' },
    { href: '/dashboard/ventas', label: 'Registrar venta' },
    { href: '/dashboard/asistencias', label: 'Registrar asistencia' },
  ],
  [ENTRENADOR]: [
    { href: '/dashboard/evaluaciones', label: 'Nueva evaluación' },
    { href: '/dashboard/metas', label: 'Nueva meta' },
    { href: '/dashboard/rutinas', label: 'Asignar rutina' },
    { href: '/dashboard/cumplimiento', label: 'Cumplimiento' },
    { href: '/dashboard/clientes', label: 'Clientes' },
  ],
};

const SALUDO_POR_ROL: Record<string, string> = {
  [ADMIN]: 'Tienes acceso completo a la gestión, finanzas y seguimiento físico del gimnasio.',
  [RECEPCION]: 'Desde aquí atiendes clientes, membresías, pagos, ventas y asistencias.',
  [ENTRENADOR]: 'Desde aquí gestionas evaluaciones, metas, rutinas y el cumplimiento de tus clientes.',
};

export default function DashboardHomePage() {
  const personal = usePersonal();
  const accesos = personal.roles.flatMap((rol) => ACCESOS_POR_ROL[rol] || []);

  return (
    <div>
      <h1 className="font-display text-xl font-semibold">Hola, {personal.nombre}</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        {personal.roles.map((rol) => SALUDO_POR_ROL[rol]).filter(Boolean).join(' ') ||
          'Elige una sección en el menú para empezar.'}
      </p>

      {accesos.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {accesos.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] p-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
