import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { Conversacion, Mensaje } from '@/lib/db/models';

const CHAT_ID_PRUEBA = 999999001;

async function limpiarConversacionDePrueba() {
  const conversaciones = await Conversacion.findAll({
    where: { canal: 'TELEGRAM', chat_id: CHAT_ID_PRUEBA },
    attributes: ['id_conversacion'],
  });
  const ids = conversaciones.map((c) => c.id_conversacion);
  if (ids.length === 0) return;
  await Mensaje.destroy({ where: { id_conversacion: ids } });
  await Conversacion.destroy({ where: { id_conversacion: ids } });
}

beforeAll(limpiarConversacionDePrueba);
afterAll(limpiarConversacionDePrueba);

describe('modelos Conversacion y Mensaje', () => {
  it('Conversacion nace en IA_ACTIVA por defecto y Mensaje queda asociado a su conversacion', async () => {
    const conversacion = await Conversacion.create({ canal: 'TELEGRAM', chat_id: CHAT_ID_PRUEBA });
    expect(conversacion.estado).toBe('IA_ACTIVA');

    await Mensaje.create({
      id_conversacion: conversacion.id_conversacion,
      emisor: 'CLIENTE',
      contenido: 'hola',
    });

    const mensajes = await conversacion.getMensajes();
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0].emisor).toBe('CLIENTE');
    expect(mensajes[0].contenido).toBe('hola');
  });
});
