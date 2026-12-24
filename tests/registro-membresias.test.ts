import { describe, it, expect, afterAll } from 'vitest';
import { GET as registroGET, POST as registroPOST } from '@/app/api/registro-membresias/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { Cliente, RegistroMembresia, Pago, Notificacion } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';

const ID_RECEPCION = 3;
const ID_ENTRENADOR = 4;
const ID_MEMBRESIA = 1; // sembrada por scripts/seed.mjs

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

async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    reqBody(`http://x/api/jornadas-caja/${id}/cerrar`, 'PATCH', token, { efectivo_contado: 0 }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

const clientesCreados: Cliente[] = [];
const registrosCreados: number[] = [];

afterAll(async () => {
  if (registrosCreados.length) {
    await Pago.destroy({ where: { id_registro: registrosCreados } });
    await RegistroMembresia.destroy({ where: { id_registro: registrosCreados } });
  }
  if (clientesCreados.length) {
    await Notificacion.destroy({ where: { id_cliente: clientesCreados.map((c) => c.id_cliente) } });
  }
  for (const c of clientesCreados) await c.destroy();
});

async function crearCliente(sufijo: string) {
  const cliente = await Cliente.create({
    nombre: 'Inscripcion',
    apellido: sufijo,
    telefono: `7000${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
    fecha_nacimiento: '1990-01-01',
    registrado_por: 2,
  });
  clientesCreados.push(cliente);
  return cliente;
}

describe('GET /api/registro-membresias', () => {
  it('RECEPCION ve el listado de membresías vigentes', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await registroGET(reqGet('http://x/api/registro-membresias', token));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('ENTRENADOR no tiene permiso para ver inscripciones', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const res = await registroGET(reqGet('http://x/api/registro-membresias', token));
    expect(res.status).toBe(403);
  });
});

describe('POST /api/registro-membresias', () => {
  it('rechaza con 400 si falta id_cliente o id_membresia', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, { id_cliente: 1 })
    );
    expect(res.status).toBe(400);
  });

  it('registra la membresía sin pago (sin exigir jornada abierta)', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('SinPago');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.pago).toBeNull();
    registrosCreados.push(body.registro.id_registro);
  });

  it('rechaza un pago con monto <= 0', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('MontoInvalido');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
        pago: { monto: 0, canal_cobro: 'EFECTIVO' },
      })
    );
    expect(res.status).toBe(400);
  });

  it('rechaza un canal_cobro inválido en el pago', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('CanalInvalido');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
        pago: { monto: 100, canal_cobro: 'CRIPTO' },
      })
    );
    expect(res.status).toBe(400);
  });

  it('con pago y sin jornada abierta: 409, y no crea ni el registro ni el pago', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('SinJornada');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
        pago: { monto: 100, canal_cobro: 'EFECTIVO' },
      })
    );
    expect(res.status).toBe(409);

    const registros = await RegistroMembresia.count({ where: { id_cliente: cliente.id_cliente } });
    expect(registros).toBe(0);
  });

  it('con pago y jornada abierta: crea el registro y el pago juntos (201)', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('ConPago');
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);

    try {
      const res = await registroPOST(
        reqBody('http://x/api/registro-membresias', 'POST', token, {
          id_cliente: cliente.id_cliente,
          id_membresia: ID_MEMBRESIA,
          pago: { monto: 100, canal_cobro: 'EFECTIVO' },
        })
      );
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.pago).toBeTruthy();
      expect(body.pago.id_registro).toBe(body.registro.id_registro);
      registrosCreados.push(body.registro.id_registro);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('crea un aviso MEMBRESIA_REGISTRADA al dar de alta la membresía', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('ConAviso');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
      })
    );
    const body = await res.json();
    registrosCreados.push(body.registro.id_registro);

    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_REGISTRADA' } });
    expect(notif).toBeTruthy();
    expect(notif!.get('clave_dedup')).toBe(`INSCRIPCION-${body.registro.id_registro}`);
  });

  it('con pago y sin jornada abierta (409): no deja un aviso MEMBRESIA_REGISTRADA huérfano', async () => {
    const token = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const cliente = await crearCliente('SinJornadaAviso');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
        pago: { monto: 100, canal_cobro: 'EFECTIVO' },
      })
    );
    expect(res.status).toBe(409);
    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_REGISTRADA' } });
    expect(notif).toBeNull();
  });

  it('RECEPCION/ADMIN pueden crear inscripciones; ENTRENADOR no tiene permiso', async () => {
    const token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);
    const cliente = await crearCliente('Bloqueado');
    const res = await registroPOST(
      reqBody('http://x/api/registro-membresias', 'POST', token, {
        id_cliente: cliente.id_cliente,
        id_membresia: ID_MEMBRESIA,
      })
    );
    expect(res.status).toBe(403);
  });
});
