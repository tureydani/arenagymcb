import { describe, it, expect, afterAll } from 'vitest';
import { GET as cumplimientoGET, POST as cumplimientoPOST } from '@/app/api/registros-cumplimiento/route';
import { PATCH as cumplimientoPATCH } from '@/app/api/registros-cumplimiento/[id]/route';
import { Cliente, Notificacion, RegistroCumplimiento } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { crearRutinaDePrueba, limpiarRutinaDePrueba } from './helpers/rutina';

const ID_ADMIN = 2;
const ID_RECEPCION = 3;
const ID_ENTRENADOR = 4;

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const clientesCreados: Cliente[] = [];
const rutinasCreadas: number[] = [];
const registrosCreados: number[] = [];

afterAll(async () => {
  if (registrosCreados.length) await RegistroCumplimiento.destroy({ where: { id_cumplimiento: registrosCreados } });
  for (const idRutina of rutinasCreadas) await limpiarRutinaDePrueba(idRutina);
  // asignarRutina() notifica al cliente al crear la rutina (RUTINA_ASIGNADA);
  // hay que limpiar esa notificación antes de poder borrar el cliente (FK).
  for (const c of clientesCreados) await Notificacion.destroy({ where: { id_cliente: c.id_cliente } });
  for (const c of clientesCreados) await c.destroy();
});

async function crearEjercicioDePrueba(sufijo: string) {
  const cliente = await Cliente.create({
    nombre: 'Cumplimiento',
    apellido: sufijo,
    telefono: `7007${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
    fecha_nacimiento: '1990-01-01',
    registrado_por: ID_ADMIN,
  });
  clientesCreados.push(cliente);
  const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
  const { id_rutina, id_rutina_ejercicio } = await crearRutinaDePrueba(cliente.id_cliente, token);
  rutinasCreadas.push(id_rutina);
  return { id_rutina, id_rutina_ejercicio };
}

describe('GET /api/registros-cumplimiento', () => {
  it('ENTRENADOR ve el listado', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoGET(reqGet('http://x/api/registros-cumplimiento', token));
    expect(res.status).toBe(200);
  });

  it('RECEPCION no tiene permiso para ver cumplimiento', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await cumplimientoGET(reqGet('http://x/api/registros-cumplimiento', token));
    expect(res.status).toBe(403);
  });

  it('filtrado por id_rutina incluye el nombre, series y repeticiones del ejercicio', async () => {
    const { id_rutina, id_rutina_ejercicio } = await crearEjercicioDePrueba('Filtro');
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const creado = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, { id_rutina_ejercicio })
    );
    const { id_cumplimiento } = await creado.json();
    registrosCreados.push(id_cumplimiento);

    const res = await cumplimientoGET(reqGet(`http://x/api/registros-cumplimiento?id_rutina=${id_rutina}`, token));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].ejercicio.series).toBe(3);
    expect(body.data[0].ejercicio.repeticiones).toBe(10);
  });
});

describe('POST /api/registros-cumplimiento', () => {
  it('ENTRENADOR registra el cumplimiento de un ejercicio (201)', async () => {
    const { id_rutina_ejercicio } = await crearEjercicioDePrueba('Crear');
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, {
        id_rutina_ejercicio,
        series_realizadas: 3,
        repeticiones_realizadas: 10,
        peso_usado_kg: 40,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.completado).toBe(true);
    registrosCreados.push(body.id_cumplimiento);
  });

  it('rechaza con 400 si falta id_rutina_ejercicio', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, { series_realizadas: 3 })
    );
    expect(res.status).toBe(400);
  });

  it('404 si el ejercicio de rutina no existe', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, { id_rutina_ejercicio: 999999 })
    );
    expect(res.status).toBe(404);
  });

  it('permite registrar un ejercicio no completado', async () => {
    const { id_rutina_ejercicio } = await crearEjercicioDePrueba('NoCompletado');
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, {
        id_rutina_ejercicio,
        completado: false,
        observaciones: 'No pudo terminar',
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.completado).toBe(false);
    registrosCreados.push(body.id_cumplimiento);
  });

  it('RECEPCION no tiene permiso para registrar cumplimiento', async () => {
    const { id_rutina_ejercicio } = await crearEjercicioDePrueba('Bloqueado');
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, { id_rutina_ejercicio })
    );
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/registros-cumplimiento/[id]', () => {
  it('ENTRENADOR edita series, peso y observaciones', async () => {
    const { id_rutina_ejercicio } = await crearEjercicioDePrueba('Editar');
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const creado = await cumplimientoPOST(
      reqBody('http://x/api/registros-cumplimiento', 'POST', token, { id_rutina_ejercicio, series_realizadas: 2 })
    );
    const { id_cumplimiento } = await creado.json();
    registrosCreados.push(id_cumplimiento);

    const res = await cumplimientoPATCH(
      reqBody(`http://x/api/registros-cumplimiento/${id_cumplimiento}`, 'PATCH', token, {
        series_realizadas: 4,
        peso_usado_kg: 45,
        observaciones: 'Subió el peso',
      }),
      { params: Promise.resolve({ id: String(id_cumplimiento) }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.series_realizadas).toBe(4);
    expect(Number(body.peso_usado_kg)).toBe(45);
  });

  it('404 si el id no existe', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await cumplimientoPATCH(
      reqBody('http://x/api/registros-cumplimiento/999999', 'PATCH', token, { series_realizadas: 1 }),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });

  it('RECEPCION no tiene permiso para editar cumplimiento', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await cumplimientoPATCH(
      reqBody('http://x/api/registros-cumplimiento/1', 'PATCH', token, { series_realizadas: 1 }),
      { params: Promise.resolve({ id: '1' }) }
    );
    expect(res.status).toBe(403);
  });
});
