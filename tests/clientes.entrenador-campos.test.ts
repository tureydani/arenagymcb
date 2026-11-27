import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as clientesGET } from '@/app/api/clientes/route';
import { Cliente } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

function req(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('GET /api/clientes: recorte de campos para ENTRENADOR', () => {
  let cliente: Cliente;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Trim',
      apellido: 'Fields',
      telefono: '70000110',
      email: 'trim@test.com',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('ENTRENADOR-only: solo campos mínimos, sin telefono/email/fecha_nacimiento', async () => {
    const token = await tokenPara(['ENTRENADOR'], 4);
    const res = await clientesGET(req('http://x/api/clientes?limit=100', token));
    const body = await res.json();
    const fila = body.data.find((c: { id_cliente: number }) => c.id_cliente === cliente.id_cliente);

    expect(fila).toBeTruthy();
    expect(fila.telefono).toBeUndefined();
    expect(fila.email).toBeUndefined();
    expect(fila.fecha_nacimiento).toBeUndefined();
    expect(typeof fila.consentimiento_vigente).toBe('boolean');
  });

  it('ADMIN: shape completo sin regresión', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await clientesGET(req('http://x/api/clientes?limit=100', token));
    const body = await res.json();
    const fila = body.data.find((c: { id_cliente: number }) => c.id_cliente === cliente.id_cliente);

    expect(fila.telefono).toBe('70000110');
    expect(fila.email).toBe('trim@test.com');
  });

  it('ADMIN + ENTRENADOR juntos: no se recorta (hereda el acceso completo)', async () => {
    const token = await tokenPara(['ADMIN', 'ENTRENADOR'], 2);
    const res = await clientesGET(req('http://x/api/clientes?limit=100', token));
    const body = await res.json();
    const fila = body.data.find((c: { id_cliente: number }) => c.id_cliente === cliente.id_cliente);

    expect(fila.telefono).toBe('70000110');
  });
});
