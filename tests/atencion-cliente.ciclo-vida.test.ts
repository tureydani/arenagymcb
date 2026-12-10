import { describe, it, expect, afterAll } from 'vitest';
import { tomarConversacion } from '@/lib/db/tomarConversacion';
import { devolverConversacionIA } from '@/lib/db/devolverConversacionIA';
import { cerrarConversacion } from '@/lib/db/cerrarConversacion';
import { listarConversaciones } from '@/lib/db/listarConversaciones';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

const ID_ADMIN = 2;
const ID_RECEPCION = 3;

afterAll(async () => {
  await limpiarConversacionesDePrueba();
});

describe('ciclo de vida de conversaciones', () => {
  it('tomarConversacion sobre una PENDIENTE_RECEPCION la pasa a ATENDIDA_HUMANO', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });

    const resultado = await tomarConversacion(conversacion.get('id_conversacion') as number, ID_ADMIN);

    expect(resultado).not.toBeNull();
    expect(resultado!.estado).toBe('ATENDIDA_HUMANO');
    expect(resultado!.id_personal_atiende).toBe(ID_ADMIN);
    expect(resultado!.fecha_toma).not.toBeNull();
  });

  it('tomarConversacion llamado dos veces sobre la misma conversacion devuelve null la segunda vez', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const primera = await tomarConversacion(idConversacion, ID_ADMIN);
    const segunda = await tomarConversacion(idConversacion, ID_RECEPCION);

    expect(primera).not.toBeNull();
    expect(segunda).toBeNull();
  });

  it('tomarConversacion sobre una IA_ACTIVA devuelve null', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });

    const resultado = await tomarConversacion(conversacion.get('id_conversacion') as number, ID_ADMIN);

    expect(resultado).toBeNull();
  });

  it('devolverConversacionIA sobre una ATENDIDA_HUMANO propia la vuelve IA_ACTIVA', async () => {
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      idPersonalAtiende: ID_ADMIN,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await devolverConversacionIA(idConversacion, ID_ADMIN);

    expect(resultado).not.toBeNull();
    expect(resultado!.estado).toBe('IA_ACTIVA');
    expect(resultado!.id_personal_atiende).toBeNull();
  });

  it('devolverConversacionIA con otro idPersonal devuelve null y no cambia la fila', async () => {
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      idPersonalAtiende: ID_ADMIN,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await devolverConversacionIA(idConversacion, ID_RECEPCION);

    expect(resultado).toBeNull();

    const { data } = await listarConversaciones({});
    const fila = data.find((c) => c.id_conversacion === idConversacion);
    expect(fila?.estado).toBe('ATENDIDA_HUMANO');
    expect(fila?.id_personal_atiende).toBe(ID_ADMIN);
  });

  it('cerrarConversacion sobre una ATENDIDA_HUMANO propia la vuelve CERRADA', async () => {
    const conversacion = await crearConversacionDePrueba({
      estado: 'ATENDIDA_HUMANO',
      idPersonalAtiende: ID_ADMIN,
    });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await cerrarConversacion(idConversacion, ID_ADMIN);

    expect(resultado).not.toBeNull();
    expect(resultado!.estado).toBe('CERRADA');
    expect(resultado!.fecha_cierre).not.toBeNull();
  });

  it('listarConversaciones filtra por estado', async () => {
    await crearConversacionDePrueba({ estado: 'PENDIENTE_RECEPCION' });
    await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });

    const { data } = await listarConversaciones({ estado: 'PENDIENTE_RECEPCION' });

    expect(data.length).toBeGreaterThan(0);
    for (const fila of data) {
      expect(fila.estado).toBe('PENDIENTE_RECEPCION');
    }
  });
});
