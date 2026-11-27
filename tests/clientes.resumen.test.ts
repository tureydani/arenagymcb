import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as resumenGET } from '@/app/api/clientes/[id]/resumen/route';
import { Cliente, Evaluacion, Meta, Rutina } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

const ID_ENTRENADOR = 4;

function req(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('GET /api/clientes/[id]/resumen', () => {
  let conDatos: Cliente;
  let sinDatos: Cliente;
  let evaluacion: Evaluacion;
  let meta: Meta;
  let rutina: Rutina;

  beforeAll(async () => {
    conDatos = await Cliente.create({
      nombre: 'Res',
      apellido: 'Con',
      telefono: '70000120',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      consentimiento_at: new Date(),
      consentimiento_version: '1.0',
    });
    sinDatos = await Cliente.create({ nombre: 'Res', apellido: 'Sin', telefono: '70000121', fecha_nacimiento: '1990-01-01', registrado_por: 2 });

    evaluacion = await Evaluacion.create({ id_cliente: conDatos.id_cliente, id_entrenador: ID_ENTRENADOR, peso_kg: 70 });
    meta = await Meta.create({ id_cliente: conDatos.id_cliente, id_entrenador: ID_ENTRENADOR, tipo_medida: 'PESO', valor_inicial: 80, valor_objetivo: 70 });
    rutina = await Rutina.create({ id_cliente: conDatos.id_cliente, id_entrenador: ID_ENTRENADOR, nombre: 'Plan', origen: 'MANUAL', estado: 'ACTIVA' });
  });

  afterAll(async () => {
    await evaluacion.destroy();
    await meta.destroy();
    await rutina.destroy();
    await conDatos.destroy();
    await sinDatos.destroy();
  });

  it('returns populated resumen for a client with data', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await resumenGET(req(`http://x/api/clientes/${conDatos.id_cliente}/resumen`, token), {
      params: Promise.resolve({ id: String(conDatos.id_cliente) }),
    });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ultima_evaluacion.id_evaluacion).toBe(evaluacion.id_evaluacion);
    expect(body.metas_activas.length).toBe(1);
    expect(body.rutina_activa.id_rutina).toBe(rutina.id_rutina);
    expect(body.consentimiento_vigente).toBe(true);
  });

  it('returns nulls/empty for a client with no data', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await resumenGET(req(`http://x/api/clientes/${sinDatos.id_cliente}/resumen`, token), {
      params: Promise.resolve({ id: String(sinDatos.id_cliente) }),
    });
    const body = await res.json();
    expect(body.ultima_evaluacion).toBeNull();
    expect(body.metas_activas).toEqual([]);
    expect(body.rutina_activa).toBeNull();
    expect(body.consentimiento_vigente).toBe(false);
  });

  it('blocks RECEPCION', async () => {
    const token = await tokenPara(['RECEPCION'], 3);
    const res = await resumenGET(req(`http://x/api/clientes/${conDatos.id_cliente}/resumen`, token), {
      params: Promise.resolve({ id: String(conDatos.id_cliente) }),
    });
    expect(res.status).toBe(403);
  });
});
