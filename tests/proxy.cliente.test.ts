import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';
import { firmarTokenPersonal } from '@/lib/auth/personalAuth';

describe('proxy: /api/cliente/*', () => {
  it('allows POST /api/cliente/login without a token', async () => {
    const req = new NextRequest('http://localhost/api/cliente/login', { method: 'POST' });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('allows POST /api/cliente/activar-cuenta without a token', async () => {
    const req = new NextRequest('http://localhost/api/cliente/activar-cuenta', { method: 'POST' });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('allows POST /api/telegram/webhook without a personal/cliente token (Telegram no manda uno)', async () => {
    const req = new NextRequest('http://localhost/api/telegram/webhook', { method: 'POST' });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('blocks /api/cliente/perfil with no token', async () => {
    const req = new NextRequest('http://localhost/api/cliente/perfil', { method: 'GET' });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });

  it('allows /api/cliente/perfil with a valid cliente token', async () => {
    const token = await firmarTokenCliente({ id_cliente: 1, nombre: 'A', apellido: 'B', telefono: '1' });
    const req = new NextRequest('http://localhost/api/cliente/perfil', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });

  it('blocks /api/cliente/perfil with a personal token (wrong secret)', async () => {
    const token = await firmarTokenPersonal({ id_personal: 1, usuario: 'x', nombre: 'A', apellido: 'B', roles: ['ADMIN'] });
    const req = new NextRequest('http://localhost/api/cliente/perfil', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });

  it('blocks /api/clientes (staff route) with a cliente token (wrong secret)', async () => {
    const token = await firmarTokenCliente({ id_cliente: 1, nombre: 'A', apellido: 'B', telefono: '1' });
    const req = new NextRequest('http://localhost/api/clientes', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });
});
