import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as listGET } from '@/app/api/cliente/notificaciones/route';
import { PATCH as itemPATCH, DELETE as itemDELETE } from '@/app/api/cliente/notificaciones/[id]/route';
import { PATCH as marcarTodasPATCH } from '@/app/api/cliente/notificaciones/marcar-todas-leidas/route';
import { Cliente, Notificacion } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

function req(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('/api/cliente/notificaciones', () => {
  let clienteA: Cliente;
  let clienteB: Cliente;
  let tokenA: string;
  let tokenB: string;
  let notifA: Notificacion;
  let notifB: Notificacion;

  beforeAll(async () => {
    clienteA = await Cliente.create({ nombre: 'N', apellido: 'A', telefono: '70000080', fecha_nacimiento: '1990-01-01', registrado_por: 2 });
    clienteB = await Cliente.create({ nombre: 'N', apellido: 'B', telefono: '70000081', fecha_nacimiento: '1990-01-01', registrado_por: 2 });
    tokenA = await firmarTokenCliente(clienteA);
    tokenB = await firmarTokenCliente(clienteB);
    notifA = await Notificacion.create({ id_cliente: clienteA.id_cliente, tipo: 'RUTINA_ASIGNADA', titulo: 'Hola', mensaje: 'Msg', leida: false });
    notifB = await Notificacion.create({ id_cliente: clienteB.id_cliente, tipo: 'RUTINA_ASIGNADA', titulo: 'Hola2', mensaje: 'Msg2', leida: false });
  });

  afterAll(async () => {
    await Notificacion.destroy({ where: { id_cliente: [clienteA.id_cliente, clienteB.id_cliente] } });
    await clienteA.destroy();
    await clienteB.destroy();
  });

  it('GET lists only own notificaciones', async () => {
    const res = await listGET(req('GET', 'http://x/api/cliente/notificaciones', tokenA));
    const body = await res.json();
    expect(body.map((n: { id_notificacion: number }) => n.id_notificacion)).toEqual([notifA.id_notificacion]);
  });

  it('PATCH on a notification belonging to a different client returns 404', async () => {
    const res = await itemPATCH(
      req('PATCH', `http://x/api/cliente/notificaciones/${notifB.id_notificacion}`, tokenA, { leida: true }),
      { params: Promise.resolve({ id: String(notifB.id_notificacion) }) }
    );
    expect(res.status).toBe(404);
  });

  it('PATCH own notification marks it as read', async () => {
    const res = await itemPATCH(
      req('PATCH', `http://x/api/cliente/notificaciones/${notifA.id_notificacion}`, tokenA, { leida: true }),
      { params: Promise.resolve({ id: String(notifA.id_notificacion) }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.leida).toBe(true);
  });

  it('DELETE on a notification belonging to a different client returns 404', async () => {
    const res = await itemDELETE(
      req('DELETE', `http://x/api/cliente/notificaciones/${notifB.id_notificacion}`, tokenA),
      { params: Promise.resolve({ id: String(notifB.id_notificacion) }) }
    );
    expect(res.status).toBe(404);
  });

  it('marcar-todas-leidas returns the count updated for the caller only', async () => {
    await Notificacion.create({ id_cliente: clienteA.id_cliente, tipo: 'RUTINA_ASIGNADA', titulo: 'Otra', mensaje: 'Msg3', leida: false });
    const res = await marcarTodasPATCH(req('PATCH', 'http://x/api/cliente/notificaciones/marcar-todas-leidas', tokenA));
    const body = await res.json();
    expect(body.cantidad).toBe(1);

    const resB = await listGET(req('GET', 'http://x/api/cliente/notificaciones', tokenB));
    const bodyB = await resB.json();
    expect(bodyB[0].leida).toBe(false);
  });
});
