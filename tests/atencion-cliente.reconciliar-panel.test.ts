import { describe, it, expect } from 'vitest';
import { reconciliarEstadoPanel } from '@/app/dashboard/atencion-cliente/reconciliarEstadoPanel';
import type { FilaConversacion } from '@/app/dashboard/atencion-cliente/tipos';

function fila(overrides: Partial<FilaConversacion>): FilaConversacion {
  return {
    id_conversacion: 1, canal: 'TELEGRAM', chat_id: 1, estado: 'ATENDIDA_HUMANO',
    nombre_contacto: 'Maria', fecha_ultimo_mensaje: null, fecha_derivacion: null,
    personalAtiende: { id_personal: 9, nombre: 'Ana', apellido: 'Lopez' }, ultimo_mensaje: null,
    ...overrides,
  };
}

describe('reconciliarEstadoPanel', () => {
  it('sin cambios: aviso null, fila actualizada a la fresca', () => {
    const anterior = fila({});
    const fresca = fila({ ultimo_mensaje: { emisor: 'CLIENTE', contenido: 'hola' } });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBeNull();
    expect(r.fila).toEqual(fresca);
  });

  it('otro miembro del personal la tomo: aviso con su nombre', () => {
    const anterior = fila({ estado: 'PENDIENTE_RECEPCION', personalAtiende: null });
    const fresca = fila({ estado: 'ATENDIDA_HUMANO', personalAtiende: { id_personal: 5, nombre: 'Carlos', apellido: 'Rojas' } });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación ahora la atiende Carlos Rojas.');
  });

  it('se cerro: aviso de cerrada', () => {
    const anterior = fila({});
    const fresca = fila({ estado: 'CERRADA' });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación fue cerrada.');
  });

  it('volvio a la IA: aviso correspondiente', () => {
    const anterior = fila({});
    const fresca = fila({ estado: 'IA_ACTIVA', personalAtiende: null });
    const r = reconciliarEstadoPanel(anterior, fresca, 9);
    expect(r.aviso).toBe('Esta conversación volvió a la IA.');
  });

  it('ya no existe (fresca null): mantiene la fila anterior y avisa que no esta disponible', () => {
    const anterior = fila({});
    const r = reconciliarEstadoPanel(anterior, null, 9);
    expect(r.aviso).toBe('Esta conversación ya no está disponible.');
    expect(r.fila).toEqual(anterior);
  });
});
