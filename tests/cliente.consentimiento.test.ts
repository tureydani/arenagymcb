import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as consentGET, POST as consentPOST } from '@/app/api/cliente/consentimiento/route';
import { POST as revocarPOST } from '@/app/api/cliente/consentimiento/revocar/route';
import { Cliente } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

function req(method: string, url: string, token: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('consentimiento informado (cliente)', () => {
  let cliente: Cliente;
  let token: string;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Con',
      apellido: 'Sent',
      telefono: '70000040',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    token = await firmarTokenCliente(cliente);
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('GET antes de aceptar: vigente false', async () => {
    const res = await consentGET(req('GET', 'http://x/api/cliente/consentimiento', token));
    const body = await res.json();
    expect(body.vigente).toBe(false);
    expect(body.version_actual).toBe('1.0');
  });

  it('POST con la versión correcta fija vigente true', async () => {
    const res = await consentPOST(req('POST', 'http://x/api/cliente/consentimiento', token, { version: '1.0' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.vigente).toBe(true);
  });

  it('POST con una versión distinta a la vigente → 422', async () => {
    const res = await consentPOST(req('POST', 'http://x/api/cliente/consentimiento', token, { version: '0.9' }));
    expect(res.status).toBe(422);
  });

  it('revocar deja vigente false pero conserva aceptado_at', async () => {
    const antes = await (await consentGET(req('GET', 'http://x/api/cliente/consentimiento', token))).json();
    const res = await revocarPOST(req('POST', 'http://x/api/cliente/consentimiento/revocar', token));
    expect(res.status).toBe(200);

    const despues = await (await consentGET(req('GET', 'http://x/api/cliente/consentimiento', token))).json();
    expect(despues.vigente).toBe(false);
    expect(despues.aceptado_at).toBe(antes.aceptado_at);
    expect(despues.revocado_at).toBeTruthy();
  });

  it('revocar de nuevo sin consentimiento vigente → 409', async () => {
    const res = await revocarPOST(req('POST', 'http://x/api/cliente/consentimiento/revocar', token));
    expect(res.status).toBe(409);
  });
});
