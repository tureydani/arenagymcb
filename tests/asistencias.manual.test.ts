import { describe, it, expect, afterAll, vi } from 'vitest';
import { GET as asistenciasGET, POST as asistenciasPOST } from '@/app/api/asistencias/route';
import { PATCH as anularPATCH } from '@/app/api/asistencias/[id]/anular/route';
import { Cliente, RegistroMembresia, Asistencia, Membresia, Notificacion } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

const ID_RECEPCION = 3;
const ID_ENTRENADOR = 4;

function reqGet(url: string, token?: string) {
  return new Request(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const clientesCreados: Cliente[] = [];
const registrosCreados: RegistroMembresia[] = [];

afterAll(async () => {
  for (const c of clientesCreados) {
    await Asistencia.destroy({ where: { id_cliente: c.id_cliente } });
  }
  for (const r of registrosCreados) await r.destroy();
  for (const c of clientesCreados) await c.destroy();
});

async function crearClienteConMembresia(sufijo: string) {
  const cliente = await Cliente.create({
    nombre: 'Asistencia',
    apellido: sufijo,
    telefono: `7002${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
    fecha_nacimiento: '1990-01-01',
    registrado_por: 2,
  });
  clientesCreados.push(cliente);
  const registro = await RegistroMembresia.create({
    id_cliente: cliente.id_cliente,
    id_membresia: 1,
    registrado_por: 2,
  });
  registrosCreados.push(registro);
  return cliente;
}

describe('GET /api/asistencias', () => {
  it('RECEPCION ve el listado paginado', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasGET(reqGet('http://x/api/asistencias', token));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe('POST /api/asistencias (manual)', () => {
  it('registra una asistencia manual para un cliente con membresía vigente (201)', async () => {
    const cliente = await crearClienteConMembresia('Manual');
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.metodo).toBe('MANUAL');
  });

  it('rechaza con 400 un metodo inválido', async () => {
    const cliente = await crearClienteConMembresia('MetodoInvalido');
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'TELEFONO' })
    );
    expect(res.status).toBe(400);
  });

  it('rechaza con 409 un cliente sin membresía vigente', async () => {
    const cliente = await Cliente.create({
      nombre: 'Sin',
      apellido: 'Membresia',
      telefono: `7003${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    clientesCreados.push(cliente);
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(409);
  });

  it('rechaza con 409 una segunda asistencia el mismo día', async () => {
    const cliente = await crearClienteConMembresia('Repetida');
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    const segunda = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(segunda.status).toBe(409);
  });

  it('ENTRENADOR no tiene permiso para registrar asistencias', async () => {
    const cliente = await crearClienteConMembresia('Bloqueado');
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/asistencias/[id]/anular', () => {
  it('rechaza con 400 si falta el motivo', async () => {
    const cliente = await crearClienteConMembresia('SinMotivo');
    const token = await tokenPara(['ADMIN'], 2);
    const creada = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    const { id_asistencia } = await creada.json();

    const res = await anularPATCH(
      reqBody(`http://x/api/asistencias/${id_asistencia}/anular`, 'PATCH', token, {}),
      { params: Promise.resolve({ id: String(id_asistencia) }) }
    );
    expect(res.status).toBe(400);
  });

  it('ADMIN anula una asistencia con motivo (200), y anularla de nuevo da 404', async () => {
    const cliente = await crearClienteConMembresia('Anular');
    const token = await tokenPara(['ADMIN'], 2);
    const creada = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    const { id_asistencia } = await creada.json();

    const res = await anularPATCH(
      reqBody(`http://x/api/asistencias/${id_asistencia}/anular`, 'PATCH', token, { motivo: 'Registrada por error' }),
      { params: Promise.resolve({ id: String(id_asistencia) }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.anulado).toBe(true);
    expect(body.motivo_anulacion).toBe('Registrada por error');

    const segunda = await anularPATCH(
      reqBody(`http://x/api/asistencias/${id_asistencia}/anular`, 'PATCH', token, { motivo: 'De nuevo' }),
      { params: Promise.resolve({ id: String(id_asistencia) }) }
    );
    expect(segunda.status).toBe(404);
  });

  it('404 si el id no existe', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await anularPATCH(
      reqBody('http://x/api/asistencias/999999/anular', 'PATCH', token, { motivo: 'No existe' }),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(404);
  });

  it('RECEPCION no tiene permiso para anular asistencias (solo ADMIN)', async () => {
    const cliente = await crearClienteConMembresia('BloqueadoAnular');
    const tokenAdmin = await tokenPara(['ADMIN'], 2);
    const creada = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', tokenAdmin, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    const { id_asistencia } = await creada.json();

    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await anularPATCH(
      reqBody(`http://x/api/asistencias/${id_asistencia}/anular`, 'PATCH', tokenRecepcion, { motivo: 'Intento' }),
      { params: Promise.resolve({ id: String(id_asistencia) }) }
    );
    expect(res.status).toBe(403);
  });
});

describe('POST /api/asistencias — aviso de límite de accesos', () => {
  it('crea ASISTENCIA_LIMITE cuando queda 1 acceso', async () => {
    const membresia = await Membresia.create({
      nombre: 'Pase 2', duracion_dias: 30, precio: 50, limite_asistencias: 2, activo: true,
    });
    const cliente = await Cliente.create({
      nombre: 'Asistencia', apellido: 'Limite1', telefono: `7004${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2 });
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);

    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(201);

    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE' } });
    expect(notif).toBeTruthy();
    expect(notif!.get('clave_dedup')).toBe(`ASIST-LIM-1-${registro.id_registro}`);

    await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
    await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
    await registro.destroy();
    await cliente.destroy();
    await membresia.destroy();
  });

  it('crea ASISTENCIA_LIMITE cuando se alcanza el límite (0 restantes)', async () => {
    const membresia = await Membresia.create({
      nombre: 'Pase 1', duracion_dias: 30, precio: 30, limite_asistencias: 1, activo: true,
    });
    const cliente = await Cliente.create({
      nombre: 'Asistencia', apellido: 'Limite0', telefono: `7005${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2 });
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);

    await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );

    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE' } });
    expect(notif!.get('clave_dedup')).toBe(`ASIST-LIM-0-${registro.id_registro}`);

    await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
    await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
    await registro.destroy();
    await cliente.destroy();
    await membresia.destroy();
  });

  it('NO crea aviso en un plan ilimitado', async () => {
    const cliente = await crearClienteConMembresia('Ilimitado'); // existing helper, id_membresia: 1 (limite NULL)
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE' } });
    expect(notif).toBeNull();
  });

  it('un intento ya sin accesos disponibles da 409 y no crea ninguna notificación', async () => {
    const membresia = await Membresia.create({
      nombre: 'Pase agotado', duracion_dias: 30, precio: 30, limite_asistencias: 1, activo: true,
    });
    const cliente = await Cliente.create({
      nombre: 'Asistencia', apellido: 'Agotado', telefono: `7007${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2 });
    // Asistencia de "ayer" creada directamente (sin pasar por la ruta) para dejar el límite ya consumido.
    const ayer = new Date(); ayer.setUTCDate(ayer.getUTCDate() - 1);
    await Asistencia.create({ id_cliente: cliente.id_cliente, id_registro: registro.id_registro, fecha_hora: ayer, metodo: 'MANUAL', id_personal: 2 });

    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(409);
    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE' } });
    expect(notif).toBeNull();

    await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
    await registro.destroy();
    await cliente.destroy();
    await membresia.destroy();
  });

  it('calcula bien los restantes cuando ya hay accesos usados (asistencias_usadas llega como string de Postgres)', async () => {
    const membresia = await Membresia.create({
      nombre: 'Pase 12', duracion_dias: 30, precio: 100, limite_asistencias: 12, activo: true,
    });
    const cliente = await Cliente.create({
      nombre: 'Asistencia', apellido: 'ConHistorial', telefono: `7008${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2 });
    // Un acceso previo (de "ayer"), para que asistencias_usadas sea 1 antes del check-in de hoy.
    const ayer = new Date(); ayer.setUTCDate(ayer.getUTCDate() - 1);
    await Asistencia.create({ id_cliente: cliente.id_cliente, id_registro: registro.id_registro, fecha_hora: ayer, metodo: 'MANUAL', id_personal: 2 });

    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await asistenciasPOST(
      reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
    );
    expect(res.status).toBe(201);

    // 12 - (1 usada + 1 de hoy) = 10 restantes: no debe generar ningún aviso.
    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE' } });
    expect(notif).toBeNull();

    await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
    await registro.destroy();
    await cliente.destroy();
    await membresia.destroy();
  });

  it('una falla al crear el aviso de límite no debe romper el check-in (sigue siendo 201)', async () => {
    const membresia = await Membresia.create({
      nombre: 'Pase 2b', duracion_dias: 30, precio: 50, limite_asistencias: 2, activo: true,
    });
    const cliente = await Cliente.create({
      nombre: 'Asistencia', apellido: 'AvisoFalla', telefono: `7009${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2 });
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);

    const spy = vi.spyOn(Notificacion, 'findOrCreate').mockRejectedValueOnce(new Error('fallo simulado al crear la notificación'));
    try {
      const res = await asistenciasPOST(
        reqBody('http://x/api/asistencias', 'POST', token, { id_cliente: cliente.id_cliente, metodo: 'MANUAL' })
      );
      expect(res.status).toBe(201);
      const asistencia = await Asistencia.findOne({ where: { id_cliente: cliente.id_cliente } });
      expect(asistencia).toBeTruthy();
    } finally {
      spy.mockRestore();
      await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy();
      await cliente.destroy();
      await membresia.destroy();
    }
  });
});
