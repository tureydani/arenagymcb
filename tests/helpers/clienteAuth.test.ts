import { describe, it, expect } from 'vitest';
import { firmarTokenCliente, verificarAuthCliente } from '@/lib/auth/clienteAuth';
import { verificarAuthPersonal } from '@/lib/auth/personalAuth';

describe('clienteAuth', () => {
  it('produces a token verificarAuthCliente accepts, with rol CLIENTE', async () => {
    const token = await firmarTokenCliente({ id_cliente: 9, nombre: 'Ana', apellido: 'Pérez', telefono: '71234567' });
    const req = new Request('http://x', { headers: { authorization: `Bearer ${token}` } });
    const payload = await verificarAuthCliente(req);
    expect(payload?.id_cliente).toBe(9);
    expect(payload?.rol).toBe('CLIENTE');
  });

  it('a cliente token is rejected by verificarAuthPersonal (different secret)', async () => {
    const token = await firmarTokenCliente({ id_cliente: 9, nombre: 'Ana', apellido: 'Pérez', telefono: '71234567' });
    const req = new Request('http://x', { headers: { authorization: `Bearer ${token}` } });
    const payload = await verificarAuthPersonal(req);
    expect(payload).toBeNull();
  });

  it('returns null without an authorization header', async () => {
    const req = new Request('http://x');
    expect(await verificarAuthCliente(req)).toBeNull();
  });
});
