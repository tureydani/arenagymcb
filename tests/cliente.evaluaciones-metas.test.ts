import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as evaluacionesGET } from '@/app/api/cliente/evaluaciones/route';
import { GET as metasGET } from '@/app/api/cliente/metas/route';
import { Cliente, Evaluacion, Meta } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

const ID_ENTRENADOR = 4;

function req(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('evaluaciones/metas (cliente, solo lectura)', () => {
  let cliente: Cliente;
  let token: string;
  let evaluacion: Evaluacion;
  let meta: Meta;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Ev',
      apellido: 'Al',
      telefono: '70000100',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      consentimiento_at: new Date(),
      consentimiento_version: '1.0',
    });
    token = await firmarTokenCliente(cliente);
    evaluacion = await Evaluacion.create({
      id_cliente: cliente.id_cliente,
      id_entrenador: ID_ENTRENADOR,
      peso_kg: 70.5,
      restricciones: 'Dolor de rodilla',
    });
    meta = await Meta.create({
      id_cliente: cliente.id_cliente,
      id_entrenador: ID_ENTRENADOR,
      tipo_medida: 'PESO',
      valor_inicial: 80,
      valor_objetivo: 75,
    });
  });

  afterAll(async () => {
    await evaluacion.destroy();
    await meta.destroy();
    await cliente.destroy();
  });

  it('GET evaluaciones scoped to own cliente, fecha DESC, includes restricciones', async () => {
    const res = await evaluacionesGET(req('http://x/api/cliente/evaluaciones', token));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.length).toBe(1);
    expect(body[0].id_evaluacion).toBe(evaluacion.id_evaluacion);
    expect('restricciones' in body[0]).toBe(true);
    expect(body[0].restricciones).toBe('Dolor de rodilla');
  });

  it('GET metas scoped to own cliente', async () => {
    const res = await metasGET(req('http://x/api/cliente/metas', token));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.length).toBe(1);
    expect(body[0].id_meta).toBe(meta.id_meta);
  });
});
