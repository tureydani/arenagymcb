import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as evaluacionesGET } from '@/app/api/evaluaciones/route';
import { GET as propuestasGET, POST as propuestasPOST } from '@/app/api/propuestas-rutina/route';
import { PATCH as revisarPATCH } from '@/app/api/propuestas-rutina/[id]/revisar/route';
import { GET as rutinasGET } from '@/app/api/rutinas/route';
import { Cliente, Evaluacion, PropuestaRutina, Rutina, RutinaEjercicio, Notificacion } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { crearRutinaDePrueba, limpiarRutinaDePrueba } from './helpers/rutina';

const ID_ENTRENADOR = 4;

function req(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('Ventana de Rutinas: generar propuesta IA y aceptarla/rechazarla', () => {
  let token: string;
  let cliente: Cliente;
  let evaluacion: Evaluacion;
  let rutinaVieja: { id_rutina: number };
  let propuestaAceptada: number;
  let propuestaRechazada: number;
  let rutinaNueva: number | null = null;

  beforeAll(async () => {
    token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    cliente = await Cliente.create({
      nombre: 'Flujo', apellido: 'Rutinas', telefono: '70000150', fecha_nacimiento: '1990-01-01',
      registrado_por: 2, consentimiento_at: new Date(), consentimiento_version: '1.0',
    });
    rutinaVieja = await crearRutinaDePrueba(cliente.id_cliente, token);
    evaluacion = await Evaluacion.create({ id_cliente: cliente.id_cliente, id_entrenador: ID_ENTRENADOR, peso_kg: 70, dias_disponibles: 3 });
  });

  afterAll(async () => {
    if (rutinaNueva) {
      await RutinaEjercicio.destroy({ where: { id_rutina: rutinaNueva } });
      await Rutina.destroy({ where: { id_rutina: rutinaNueva } });
    }
    await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
    await limpiarRutinaDePrueba(rutinaVieja.id_rutina);
    await PropuestaRutina.destroy({ where: { id_cliente: cliente.id_cliente } });
    await evaluacion.destroy();
    await cliente.destroy();
  });

  it('lista la evaluación del cliente (paso 1 del modal "Generar propuesta IA")', async () => {
    const res = await evaluacionesGET(req('GET', `http://x/api/evaluaciones?id_cliente=${cliente.id_cliente}&limit=50`, token));
    const body = await res.json();
    expect(body.data.some((e: { id_evaluacion: number }) => e.id_evaluacion === evaluacion.id_evaluacion)).toBe(true);
  });

  it('genera dos propuestas PENDIENTE para el cliente', async () => {
    const r1 = await propuestasPOST(req('POST', 'http://x/api/propuestas-rutina', token, { id_evaluacion: evaluacion.id_evaluacion }));
    const r2 = await propuestasPOST(req('POST', 'http://x/api/propuestas-rutina', token, { id_evaluacion: evaluacion.id_evaluacion }));
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    const b1 = await r1.json();
    const b2 = await r2.json();
    expect(b1.estado).toBe('PENDIENTE');
    expect(b2.estado).toBe('PENDIENTE');
    propuestaAceptada = b1.id_propuesta;
    propuestaRechazada = b2.id_propuesta;
  });

  it('GET /propuestas-rutina?id_cliente= devuelve solo las de este cliente (paso del modal "Ver propuestas IA")', async () => {
    const res = await propuestasGET(req('GET', `http://x/api/propuestas-rutina?id_cliente=${cliente.id_cliente}`, token));
    const body = await res.json();
    expect(body.every((p: { id_cliente: number }) => p.id_cliente === cliente.id_cliente)).toBe(true);
    expect(body.map((p: { id_propuesta: number }) => p.id_propuesta)).toEqual(
      expect.arrayContaining([propuestaAceptada, propuestaRechazada])
    );
  });

  it('rechazar una propuesta no toca las rutinas del cliente', async () => {
    const res = await revisarPATCH(
      req('PATCH', `http://x/api/propuestas-rutina/${propuestaRechazada}/revisar`, token, { decision: 'RECHAZAR', motivo_rechazo: 'No aplica para este cliente' }),
      { params: Promise.resolve({ id: String(propuestaRechazada) }) }
    );
    expect(res.status).toBe(200);
    const activa = await Rutina.findOne({ where: { id_cliente: cliente.id_cliente, estado: 'ACTIVA' } });
    expect(activa!.id_rutina).toBe(rutinaVieja.id_rutina);
  });

  it('aceptar la otra propuesta archiva la rutina vieja y GET /rutinas?estado=ACTIVA refleja solo la nueva', async () => {
    const res = await revisarPATCH(
      req('PATCH', `http://x/api/propuestas-rutina/${propuestaAceptada}/revisar`, token, { decision: 'ACEPTAR', cumple_rubrica: true }),
      { params: Promise.resolve({ id: String(propuestaAceptada) }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    rutinaNueva = body.rutina.id_rutina;

    const listaActivas = await rutinasGET(req('GET', 'http://x/api/rutinas?estado=ACTIVA&limit=100', token));
    const activas = (await listaActivas.json()).data as { id_rutina: number; id_cliente: number }[];
    const delCliente = activas.filter((r) => r.id_cliente === cliente.id_cliente);
    expect(delCliente).toHaveLength(1);
    expect(delCliente[0].id_rutina).toBe(rutinaNueva);

    // Sin filtro de estado (como la pide la tabla de Rutinas), la vieja debe
    // aparecer ARCHIVADA y la nueva ACTIVA — no solo ausente/presente del
    // listado filtrado de arriba.
    const listaCompleta = await rutinasGET(req('GET', 'http://x/api/rutinas?limit=100', token));
    const todas = (await listaCompleta.json()).data as { id_rutina: number; id_cliente: number; estado: string }[];
    const vieja = todas.find((r) => r.id_rutina === rutinaVieja.id_rutina);
    const nueva = todas.find((r) => r.id_rutina === rutinaNueva);
    expect(vieja?.estado).toBe('ARCHIVADA');
    expect(nueva?.estado).toBe('ACTIVA');
  });
});
