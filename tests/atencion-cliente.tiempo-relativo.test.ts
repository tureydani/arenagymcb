import { describe, it, expect } from 'vitest';
import { tiempoRelativo } from '@/lib/tiempoRelativo';

describe('tiempoRelativo', () => {
  const ahora = new Date('2026-12-11T12:00:00Z');

  it('menos de 1 min: "ahora"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T11:59:40Z'), ahora)).toBe('ahora');
  });
  it('minutos: "hace 12 min"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T11:48:00Z'), ahora)).toBe('hace 12 min');
  });
  it('horas: "hace 3 h"', () => {
    expect(tiempoRelativo(new Date('2026-12-11T09:00:00Z'), ahora)).toBe('hace 3 h');
  });
  it('dias: "hace 2 d"', () => {
    expect(tiempoRelativo(new Date('2026-12-09T12:00:00Z'), ahora)).toBe('hace 2 d');
  });
});
