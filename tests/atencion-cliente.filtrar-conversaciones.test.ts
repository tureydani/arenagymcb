import { describe, it, expect } from 'vitest';
import { filtrarConversaciones } from '@/app/dashboard/atencion-cliente/filtrarConversaciones';
import type { FilaConversacion } from '@/app/dashboard/atencion-cliente/tipos';

const filas = [
  { id_conversacion: 1, nombre_contacto: 'Maria Fernandez', chat_id: 111 },
  { id_conversacion: 2, nombre_contacto: null, chat_id: 222 },
] as FilaConversacion[];

describe('filtrarConversaciones', () => {
  it('filtra por nombre_contacto, sin distinguir mayusculas', () => {
    expect(filtrarConversaciones(filas, 'maria').map((f) => f.id_conversacion)).toEqual([1]);
  });
  it('filtra por chat_id cuando no hay nombre', () => {
    expect(filtrarConversaciones(filas, '222').map((f) => f.id_conversacion)).toEqual([2]);
  });
  it('texto vacio devuelve todas sin cambios', () => {
    expect(filtrarConversaciones(filas, '')).toBe(filas);
  });
  it('sin coincidencias devuelve lista vacia', () => {
    expect(filtrarConversaciones(filas, 'nada-que-matchee')).toEqual([]);
  });
});
