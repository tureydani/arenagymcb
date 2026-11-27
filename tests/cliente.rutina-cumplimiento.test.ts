import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as activaGET } from '@/app/api/cliente/rutina-activa/route';
import { GET as historialGET } from '@/app/api/cliente/rutinas/route';
import { GET as cumplimientoGET, POST as cumplimientoPOST } from '@/app/api/cliente/registros-cumplimiento/route';
import { Cliente, Rutina, RutinaEjercicio, RegistroCumplimiento } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

const ID_ENTRENADOR = 4;
const ID_MAQUINA = 3;

function req(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('rutina/cumplimiento (cliente)', () => {
  let clienteA: Cliente;
  let clienteB: Cliente;
  let tokenA: string;
  let rutinaA: Rutina;
  let ejercicioA: RutinaEjercicio;
  let rutinaB: Rutina;
  let ejercicioB: RutinaEjercicio;

  beforeAll(async () => {
    clienteA = await Cliente.create({ nombre: 'R', apellido: 'A', telefono: '70000090', fecha_nacimiento: '1990-01-01', registrado_por: 2 });
    clienteB = await Cliente.create({ nombre: 'R', apellido: 'B', telefono: '70000091', fecha_nacimiento: '1990-01-01', registrado_por: 2 });
    tokenA = await firmarTokenCliente(clienteA);

    rutinaA = await Rutina.create({ id_cliente: clienteA.id_cliente, id_entrenador: ID_ENTRENADOR, nombre: 'Plan A', origen: 'MANUAL', estado: 'ACTIVA' });
    ejercicioA = await RutinaEjercicio.create({ id_rutina: rutinaA.id_rutina, dia: 1, orden: 1, id_maquina: ID_MAQUINA, series: 3, repeticiones: 10 });

    rutinaB = await Rutina.create({ id_cliente: clienteB.id_cliente, id_entrenador: ID_ENTRENADOR, nombre: 'Plan B', origen: 'MANUAL', estado: 'ACTIVA' });
    ejercicioB = await RutinaEjercicio.create({ id_rutina: rutinaB.id_rutina, dia: 1, orden: 1, id_maquina: ID_MAQUINA, series: 3, repeticiones: 10 });
  });

  afterAll(async () => {
    await RegistroCumplimiento.destroy({ where: { id_rutina_ejercicio: [ejercicioA.id_rutina_ejercicio, ejercicioB.id_rutina_ejercicio] } });
    await ejercicioA.destroy();
    await ejercicioB.destroy();
    await rutinaA.destroy();
    await rutinaB.destroy();
    await clienteA.destroy();
    await clienteB.destroy();
  });

  it('GET rutina-activa returns the nested shape', async () => {
    const res = await activaGET(req('GET', 'http://x/api/cliente/rutina-activa', tokenA));
    const body = await res.json();
    expect(body.id_rutina).toBe(rutinaA.id_rutina);
    expect(body.ejercicios[0].maquina.id_maquina).toBe(ID_MAQUINA);
    expect(body.ejercicios[0].ultimo_cumplimiento).toBeNull();
  });

  it('GET rutinas (historial) includes the same shape in a list', async () => {
    const res = await historialGET(req('GET', 'http://x/api/cliente/rutinas', tokenA));
    const body = await res.json();
    expect(body.length).toBe(1);
    expect(body[0].id_rutina).toBe(rutinaA.id_rutina);
  });

  it('POST registros-cumplimiento for own active rutina succeeds (201)', async () => {
    const res = await cumplimientoPOST(
      req('POST', 'http://x/api/cliente/registros-cumplimiento', tokenA, {
        id_rutina_ejercicio: ejercicioA.id_rutina_ejercicio,
        completado: true,
        series_realizadas: 3,
        repeticiones_realizadas: 10,
        peso_usado_kg: 40,
      })
    );
    expect(res.status).toBe(201);
  });

  it('POST for an exercise belonging to another client rutina → 403', async () => {
    const res = await cumplimientoPOST(
      req('POST', 'http://x/api/cliente/registros-cumplimiento', tokenA, {
        id_rutina_ejercicio: ejercicioB.id_rutina_ejercicio,
        completado: true,
      })
    );
    expect(res.status).toBe(403);
  });

  it('GET registros-cumplimiento for own exercise lists the created row', async () => {
    const res = await cumplimientoGET(
      req('GET', `http://x/api/cliente/registros-cumplimiento?id_rutina_ejercicio=${ejercicioA.id_rutina_ejercicio}`, tokenA)
    );
    const body = await res.json();
    expect(body.length).toBe(1);
  });

  it('GET registros-cumplimiento for another client exercise → 403', async () => {
    const res = await cumplimientoGET(
      req('GET', `http://x/api/cliente/registros-cumplimiento?id_rutina_ejercicio=${ejercicioB.id_rutina_ejercicio}`, tokenA)
    );
    expect(res.status).toBe(403);
  });
});
