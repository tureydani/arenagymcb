import { describe, it, expect } from 'vitest';
import { tienePermiso, moduloDeRuta, SIDEBAR_POR_ROL, ADMIN, RECEPCION, ENTRENADOR } from '@/lib/auth/permisos';

describe('permisos: módulo atencion', () => {
  it('RECEPCION puede ver, tomar y responder', () => {
    expect(tienePermiso([RECEPCION], 'atencion', 'ver')).toBe(true);
    expect(tienePermiso([RECEPCION], 'atencion', 'tomar')).toBe(true);
    expect(tienePermiso([RECEPCION], 'atencion', 'responder')).toBe(true);
  });

  it('ADMIN puede ver, tomar y responder', () => {
    expect(tienePermiso([ADMIN], 'atencion', 'ver')).toBe(true);
    expect(tienePermiso([ADMIN], 'atencion', 'tomar')).toBe(true);
    expect(tienePermiso([ADMIN], 'atencion', 'responder')).toBe(true);
  });

  it('ENTRENADOR no tiene acceso a atencion', () => {
    expect(tienePermiso([ENTRENADOR], 'atencion', 'ver')).toBe(false);
    expect(tienePermiso([ENTRENADOR], 'atencion', 'tomar')).toBe(false);
  });

  it('la ruta /dashboard/atencion-cliente mapea al módulo atencion', () => {
    expect(moduloDeRuta('/dashboard/atencion-cliente')).toBe('atencion');
    expect(moduloDeRuta('/dashboard/atencion-cliente/123')).toBe('atencion');
  });

  it('RECEPCION tiene el item de sidebar como primero de ATENCIÓN AL CLIENTE', () => {
    const grupo = SIDEBAR_POR_ROL[RECEPCION].find((g) => g.titulo === 'ATENCIÓN AL CLIENTE');
    expect(grupo?.items[0]).toEqual({ href: '/dashboard/atencion-cliente', label: 'Atención al cliente' });
  });

  it('ADMIN tiene el item de sidebar justo después de Auditoría en FINANZAS Y OPERACIONES', () => {
    const items = SIDEBAR_POR_ROL[ADMIN].find((g) => g.titulo === 'FINANZAS Y OPERACIONES')!.items;
    const idx = items.findIndex((i) => i.label === 'Auditoría');
    expect(items[idx + 1]).toEqual({ href: '/dashboard/atencion-cliente', label: 'Atención al cliente' });
  });
});
