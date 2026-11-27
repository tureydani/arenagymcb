'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ToastProvider } from '@/components/ui/Toast';
import { SIDEBAR_POR_ROL, moduloDeRuta, rolPrincipal, tienePermiso } from '@/lib/auth/permisos';

export type Personal = {
  id_personal: number;
  nombre: string;
  apellido: string;
  usuario: string;
  roles: string[];
};

const PersonalContext = createContext<Personal | null>(null);

// Las páginas hijas del dashboard usan esto para saber qué puede hacer el
// usuario autenticado (gating de botones de crear/editar/anular), sin volver
// a leer sessionStorage.
export function usePersonal() {
  const personal = useContext(PersonalContext);
  if (!personal) {
    throw new Error('usePersonal debe usarse dentro de una página del dashboard');
  }
  return personal;
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const [personal, setPersonal] = useState<Personal | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const token = sessionStorage.getItem('personalToken');
    const guardado = sessionStorage.getItem('personal');

    if (!token || !guardado) {
      router.replace('/');
      return;
    }

    const datos: Personal = JSON.parse(guardado);

    // Guard de ruta: si la URL actual pertenece a un módulo que el rol no
    // puede ver (navegación manual, bookmark, o un rol distinto tras
    // recargar), se redirige a Inicio sin montar la página ni sus fetches.
    const modulo = moduloDeRuta(pathname);
    if (modulo && !tienePermiso(datos.roles, modulo, 'ver')) {
      router.replace('/dashboard');
      return;
    }

    // sessionStorage no existe en SSR, así que leerlo y pasarlo a estado
    // solo puede pasar en un efecto, al montar en el cliente.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPersonal(datos);
  }, [router, pathname]);

  function handleLogout() {
    sessionStorage.removeItem('personalToken');
    sessionStorage.removeItem('personal');
    router.push('/');
  }

  if (!personal) return null;

  const grupos: { titulo: string; items: { href: string; label: string }[] }[] =
    (SIDEBAR_POR_ROL as Record<string, { titulo: string; items: { href: string; label: string }[] }[]>)[
      rolPrincipal(personal.roles) || ''
    ] || [];

  return (
    <ToastProvider>
      <PersonalContext.Provider value={personal}>
        <div className="flex min-h-screen">
          <aside className="flex w-60 flex-col border-r border-[var(--surface-border)] bg-[var(--surface)]">
            <div className="border-b border-[var(--surface-border)] px-5 py-5">
              <p className="font-display text-lg font-bold text-[var(--accent)]">Arena Gym</p>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4">
              {grupos.map((grupo) => (
                <div key={grupo.titulo} className="mb-4">
                  <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    {grupo.titulo}
                  </p>
                  {grupo.items.map((s) => {
                    const activo = pathname === s.href;
                    return (
                      <Link
                        key={s.href}
                        href={s.href}
                        className={`mb-1 flex items-center border-l-2 px-3 py-2 text-sm ${
                          activo
                            ? 'border-[var(--accent)] bg-[var(--accent-bg)] font-medium text-[var(--accent)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--background)]'
                        }`}
                      >
                        {s.label}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="border-t border-[var(--surface-border)] px-5 py-4">
              <p className="text-sm font-medium">
                {personal.nombre} {personal.apellido}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">{personal.roles.join(', ')}</p>
              <button
                onClick={handleLogout}
                className="mt-3 text-sm text-[var(--danger)] hover:underline"
              >
                Cerrar sesión
              </button>
            </div>
          </aside>

          <main className="flex-1 bg-[var(--background)] p-8">{children}</main>
        </div>
      </PersonalContext.Provider>
    </ToastProvider>
  );
}
