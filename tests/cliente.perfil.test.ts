import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as perfilGET, PATCH as perfilPATCH } from '@/app/api/cliente/perfil/route';
import { Cliente, RegistroMembresia } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

function req(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET/PATCH /api/cliente/perfil', () => {
  let cliente: Cliente;
  let token: string;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Per',
      apellido: 'Fil',
      telefono: '70000050',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      email: 'perfil@test.com',
    });
    token = await firmarTokenCliente(cliente);
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('returns own cliente with membresia_activa null when none vigente', async () => {
    const res = await perfilGET(req('GET', 'http://x/api/cliente/perfil', token));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.cliente.id_cliente).toBe(cliente.id_cliente);
    expect(body.membresia_activa).toBeNull();
  });

  it('returns membresia_activa when a registro_membresia exists', async () => {
    const registro = await RegistroMembresia.create({
      id_cliente: cliente.id_cliente,
      id_membresia: 1,
      registrado_por: 2,
    });

    const res = await perfilGET(req('GET', 'http://x/api/cliente/perfil', token));
    const body = await res.json();
    expect(body.membresia_activa).not.toBeNull();
    expect(body.membresia_activa.id_registro).toBe(registro.id_registro);

    await registro.destroy();
  });

  it('PATCH updates only telefono/email/foto_perfil_url, ignoring other fields', async () => {
    const res = await perfilPATCH(
      req('PATCH', 'http://x/api/cliente/perfil', token, {
        telefono: '70000051',
        email: 'nuevo@test.com',
        activo: false,
      })
    );
    expect(res.status).toBe(200);

    const recargado = await Cliente.unscoped().findByPk(cliente.id_cliente);
    expect(recargado!.telefono).toBe('70000051');
    expect(recargado!.email).toBe('nuevo@test.com');
    expect(recargado!.activo).toBe(true);
  });
});
