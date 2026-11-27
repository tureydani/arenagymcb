import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as listGET, POST as propuestasPOST } from '@/app/api/propuestas-rutina/route';
import { GET as detalleGET } from '@/app/api/propuestas-rutina/[id]/route';
import { PATCH as revisarPATCH } from '@/app/api/propuestas-rutina/[id]/revisar/route';
import { Cliente, Evaluacion, PropuestaRutina, Rutina, RutinaEjercicio, Notificacion } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

const ID_ENTRENADOR = 4;

function reqBody(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('propuestas de rutina (IA)', () => {
  let clienteSinConsentimiento: Cliente;
  let evaluacionSinConsentimiento: Evaluacion;
  let cliente: Cliente;
  let evaluacion: Evaluacion;
  let token: string;
  let propuestaId: number;
  let rutinaCreada: number | null = null;

  beforeAll(async () => {
    token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);

    clienteSinConsentimiento = await Cliente.create({
      nombre: 'Sin', apellido: 'Consentimiento', telefono: '70000140', fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });

    cliente = await Cliente.create({
      nombre: 'Con', apellido: 'Consentimiento', telefono: '70000141', fecha_nacimiento: '1990-01-01', registrado_por: 2,
      consentimiento_at: new Date(), consentimiento_version: '1.0',
    });

    // Las evaluaciones también exigen consentimiento vigente (mismo trigger),
    // así que la de "sin consentimiento" se crea otorgando primero y
    // revocando después, para dejar una evaluación histórica con el cliente
    // ya sin consentimiento vigente (el caso real que cubre Review Focus #5).
    await clienteSinConsentimiento.update({ consentimiento_at: new Date(), consentimiento_version: '1.0' });
    evaluacionSinConsentimiento = await Evaluacion.create({
      id_cliente: clienteSinConsentimiento.id_cliente, id_entrenador: ID_ENTRENADOR, peso_kg: 70, dias_disponibles: 3,
    });
    await clienteSinConsentimiento.update({ consentimiento_revocado_at: new Date() });

    evaluacion = await Evaluacion.create({
      id_cliente: cliente.id_cliente, id_entrenador: ID_ENTRENADOR, peso_kg: 70, dias_disponibles: 3, minutos_por_sesion: 60,
    });
  });

  afterAll(async () => {
    if (rutinaCreada) {
      await RutinaEjercicio.destroy({ where: { id_rutina: rutinaCreada } });
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await Rutina.destroy({ where: { id_rutina: rutinaCreada } });
    }
    await PropuestaRutina.destroy({ where: { id_cliente: [cliente.id_cliente, clienteSinConsentimiento.id_cliente] } });
    await evaluacion.destroy();
    await evaluacionSinConsentimiento.destroy();
    await cliente.destroy();
    await clienteSinConsentimiento.destroy();
  });

  it('rejects a request for a client with no vigente consentimiento with a 422 surfacing the trigger message', async () => {
    const res = await propuestasPOST(
      reqBody('POST', 'http://x/api/propuestas-rutina', token, { id_evaluacion: evaluacionSinConsentimiento.id_evaluacion })
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toContain('consentimiento informado vigente');
  });

  it('creates a PENDIENTE proposal with a validated AI response (test double)', async () => {
    const res = await propuestasPOST(reqBody('POST', 'http://x/api/propuestas-rutina', token, { id_evaluacion: evaluacion.id_evaluacion }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.estado).toBe('PENDIENTE');
    expect(body.perfil_enviado.nombre).toBeUndefined();
    expect(body.respuesta_ia.ejercicios.length).toBeGreaterThan(0);
    propuestaId = body.id_propuesta;
  });

  it('GET list and detail return the created proposal', async () => {
    const list = await (await listGET(new Request('http://x/api/propuestas-rutina', { headers: { authorization: `Bearer ${token}` } }))).json();
    expect(list.some((p: { id_propuesta: number }) => p.id_propuesta === propuestaId)).toBe(true);

    const detalle = await detalleGET(new Request(`http://x/api/propuestas-rutina/${propuestaId}`, { headers: { authorization: `Bearer ${token}` } }), {
      params: Promise.resolve({ id: String(propuestaId) }),
    });
    expect(detalle.status).toBe(200);
  });

  it('PATCH revisar RECHAZAR without motivo_rechazo → 400', async () => {
    const res = await revisarPATCH(
      reqBody('PATCH', `http://x/api/propuestas-rutina/${propuestaId}/revisar`, token, { decision: 'RECHAZAR' }),
      { params: Promise.resolve({ id: String(propuestaId) }) }
    );
    expect(res.status).toBe(400);
  });

  it('PATCH revisar ACEPTAR assigns the rutina from respuesta_ia in a transaction', async () => {
    const res = await revisarPATCH(
      reqBody('PATCH', `http://x/api/propuestas-rutina/${propuestaId}/revisar`, token, { decision: 'ACEPTAR', cumple_rubrica: true, puntaje_rubrica: 5 }),
      { params: Promise.resolve({ id: String(propuestaId) }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rutina.origen).toBe('IA_REVISADA');
    expect(body.rutina.id_propuesta).toBe(propuestaId);
    expect(body.propuesta.estado).toBe('ACEPTADA');
    rutinaCreada = body.rutina.id_rutina;

    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'RUTINA_ASIGNADA' } });
    expect(notif).toBeTruthy();
  });
});
