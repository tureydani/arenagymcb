import { describe, it, expect, afterAll } from 'vitest';
import { Conversacion } from '@/lib/db/models';
import { procesarMensaje } from '@/lib/gemini/atencionCliente/agent';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

afterAll(async () => {
  await limpiarConversacionesDePrueba();
});

describe('agente de atencion al cliente (modo test)', () => {
  it('mensaje sobre plan/precio consulta planes y no deriva', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'Hola, cual es el precio del plan mensual?',
    });

    expect(resultado.derivadoHumano).toBe(false);
    expect(typeof resultado.respuesta).toBe('string');
    expect(resultado.respuesta.length).toBeGreaterThan(0);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('IA_ACTIVA');
  });

  it('mensaje pidiendo hablar con alguien deriva a humano', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'quiero hablar con alguien de recepcion',
    });

    expect(resultado.derivadoHumano).toBe(true);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('si la derivacion atomica no afecta ninguna fila (conversacion ya no IA_ACTIVA), derivadoHumano es false', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'quiero hablar con alguien de recepcion',
    });

    expect(resultado.derivadoHumano).toBe(false);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('ATENDIDA_HUMANO');
  });

  it('mensaje pidiendo hablar con una persona deriva a humano', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'necesito hablar con una persona, por favor',
    });

    expect(resultado.derivadoHumano).toBe(true);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('mensaje sobre membresia/pago/asistencia deriva sin pedir datos personales', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'quiero saber el estado de mi membresia y si mi pago de este mes ya se registro',
    });

    expect(resultado.derivadoHumano).toBe(true);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('mensaje sobre asistencia deriva sin pedir datos personales', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'cuantas asistencias me quedan este mes?',
    });

    expect(resultado.derivadoHumano).toBe(true);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('mensaje generico no reconocido responde algo y no deriva', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await procesarMensaje({
      idConversacion,
      historial: [],
      mensaje: 'buenas tardes!',
    });

    expect(resultado.derivadoHumano).toBe(false);
    expect(typeof resultado.respuesta).toBe('string');
    expect(resultado.respuesta.length).toBeGreaterThan(0);

    const actualizada = await Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('IA_ACTIVA');
  });
});
