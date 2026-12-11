import { describe, it, expect, afterAll } from 'vitest';
import { Mensaje } from '@/lib/db/models';
import { ultimosMensajesPorConversacion } from '@/lib/db/ultimosMensajesPorConversacion';
import { contarConversacionesPorEstado } from '@/lib/db/contarConversacionesPorEstado';
import { listarConversaciones } from '@/lib/db/listarConversaciones';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

// Este archivo crea Mensaje directamente (no via el helper), asi que hay
// que borrarlos antes de que limpiarConversacionesDePrueba borre sus
// conversaciones (FK mensajes.id_conversacion -> conversaciones), igual
// que hace tests/atencion-cliente.webhook.test.ts.
const idsConMensajes: number[] = [];

afterAll(async () => {
  if (idsConMensajes.length) {
    await Mensaje.destroy({ where: { id_conversacion: idsConMensajes } });
  }
  await limpiarConversacionesDePrueba();
});

describe('ultimosMensajesPorConversacion', () => {
  it('devuelve solo el mensaje mas reciente por conversacion, y nada para una sin mensajes', async () => {
    const con = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idCon = con.get('id_conversacion') as number;
    const vacia = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idVacia = vacia.get('id_conversacion') as number;
    idsConMensajes.push(idCon, idVacia);

    await Mensaje.create({ id_conversacion: idCon, emisor: 'CLIENTE', contenido: 'primero', fecha_hora: new Date(Date.now() - 1000) });
    await Mensaje.create({ id_conversacion: idCon, emisor: 'BOT', contenido: 'segundo', fuente: 'IA', fecha_hora: new Date() });

    const resultado = await ultimosMensajesPorConversacion([idCon, idVacia]);

    expect(resultado.get(idCon)).toEqual({ emisor: 'BOT', contenido: 'segundo' });
    expect(resultado.has(idVacia)).toBe(false);
  });
});

describe('contarConversacionesPorEstado', () => {
  it('cuenta PENDIENTE_RECEPCION, ATENDIDA_HUMANO e IA_ACTIVA, y nunca CERRADA', async () => {
    await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO' });
    await crearConversacionDePrueba({ estado: 'CERRADA' });

    const conteos = await contarConversacionesPorEstado();

    expect(conteos.PENDIENTE_RECEPCION).toBeGreaterThanOrEqual(1);
    expect(conteos.ATENDIDA_HUMANO).toBeGreaterThanOrEqual(1);
    expect(conteos.IA_ACTIVA).toBeGreaterThanOrEqual(0);
    expect(Object.keys(conteos).sort()).toEqual(['ATENDIDA_HUMANO', 'IA_ACTIVA', 'PENDIENTE_RECEPCION']);
  });
});

describe('listarConversaciones — preview, conteos, id', () => {
  it('cada fila trae ultimo_mensaje, y conteos trae las tres claves', async () => {
    const con = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    const idCon = con.get('id_conversacion') as number;
    idsConMensajes.push(idCon);
    await Mensaje.create({ id_conversacion: idCon, emisor: 'CLIENTE', contenido: 'hola', fecha_hora: new Date() });

    const resultado = await listarConversaciones({ estado: 'PENDIENTE_RECEPCION', page: 1, limit: 20 });

    const fila = resultado.data.find((f: { id_conversacion: number }) => f.id_conversacion === idCon);
    expect(fila.ultimo_mensaje).toEqual({ emisor: 'CLIENTE', contenido: 'hola' });
    expect(Object.keys(resultado.conteos).sort()).toEqual(['ATENDIDA_HUMANO', 'IA_ACTIVA', 'PENDIENTE_RECEPCION']);
  });

  it('con id devuelve solo esa conversacion, ignorando estado/page', async () => {
    const con = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idCon = con.get('id_conversacion') as number;

    const resultado = await listarConversaciones({ id: idCon, estado: 'PENDIENTE_RECEPCION' });

    expect(resultado.data.length).toBe(1);
    expect(resultado.data[0].id_conversacion).toBe(idCon);
  });

  it('con id de una conversacion inexistente devuelve data vacio', async () => {
    const resultado = await listarConversaciones({ id: 999999999 });
    expect(resultado.data).toEqual([]);
    expect(resultado.total).toBe(0);
  });
});
