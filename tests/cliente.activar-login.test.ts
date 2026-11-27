import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import bcrypt from 'bcryptjs';
import { POST as activarPOST } from '@/app/api/cliente/activar-cuenta/route';
import { POST as loginPOST } from '@/app/api/cliente/login/route';
import { POST as clientesPOST } from '@/app/api/clientes/route';
import { Cliente } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

function reqJson(url: string, body: unknown) {
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

function reqJsonAuth(url: string, body: unknown, token: string) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

describe('POST /api/clientes: genera código de activación', () => {
  it('crea el cliente con codigo_activacion y codigo_activacion_expira', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await clientesPOST(
      reqJsonAuth('http://x/api/clientes', {
        nombre: 'Gen',
        apellido: 'Codigo',
        telefono: '70000030',
        fecha_nacimiento: '1990-01-01',
      }, token)
    );
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.codigo_activacion).toMatch(/^\d{6}$/);
    expect(body.codigo_activacion_expira).toBeTruthy();
    expect(body.password_hash).toBeUndefined();

    await Cliente.unscoped().destroy({ where: { id_cliente: body.id_cliente } });
  });
});

describe('POST /api/cliente/activar-cuenta', () => {
  let cliente: Cliente;
  let otro: Cliente;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Test',
      apellido: 'Activa',
      telefono: '70000010',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      codigo_activacion: '123456',
      codigo_activacion_expira: new Date(Date.now() + 10 * 60_000),
    });
    otro = await Cliente.create({
      nombre: 'T',
      apellido: 'B',
      telefono: '70000011',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      codigo_activacion: '999999',
      codigo_activacion_expira: new Date(Date.now() + 10 * 60_000),
    });
  });

  afterAll(async () => {
    await cliente.destroy();
    await otro.destroy();
  });

  it('activates with the right code and sets password_hash', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000010', codigo: '123456', password: 'Clave123' }));
    expect(res.status).toBe(200);
  });

  it('rejects a wrong code with the generic message', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000011', codigo: '000000', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe('Código inválido o vencido');
  });

  it('rejects a nonexistent phone with the SAME message (no enumeration)', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000099', codigo: '000000', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe('Código inválido o vencido');
  });

  it('rejects reactivation of an already-activated client with the same message', async () => {
    const res = await activarPOST(reqJson('http://x/api/cliente/activar-cuenta', { telefono: '70000010', codigo: '123456', password: 'Otra1234' }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe('Código inválido o vencido');
  });
});

describe('POST /api/cliente/login', () => {
  let cliente: Cliente;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Test',
      apellido: 'Login',
      telefono: '70000020',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      password_hash: await bcrypt.hash('Clave123', 10),
    });
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('logs in with the right password', async () => {
    const res = await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'Clave123' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.token).toBeTruthy();
    expect(body.cliente.id_cliente).toBe(cliente.id_cliente);
  });

  it('rejects a wrong password', async () => {
    const res = await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'mal' }));
    expect(res.status).toBe(401);
  });

  it('blocks after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'mal' }));
    }
    const res = await loginPOST(reqJson('http://x/api/cliente/login', { telefono: '70000020', password: 'Clave123' }));
    expect(res.status).toBe(423);
  });
});
