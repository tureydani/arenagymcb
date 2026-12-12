import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as codigoGET, POST as codigoPOST } from '@/app/api/clientes/[id]/codigo-activacion/route';
import { Cliente } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

function req(method: string, url: string, token: string) {
  return new Request(url, { method, headers: { authorization: `Bearer ${token}` } });
}

describe('GET/POST /api/clientes/[id]/codigo-activacion', () => {
  let cliente: Cliente;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Cod',
      apellido: 'Act',
      telefono: '70000050',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      codigo_activacion: '111111',
      codigo_activacion_expira: new Date(Date.now() + 15 * 60_000),
    });
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('GET sin permiso clientes:editar → 403', async () => {
    const token = await tokenPara(['ENTRENADOR'], 4);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    expect(res.status).toBe(403);
  });

  it('GET con permiso: devuelve el código vigente y activada=false', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.activada).toBe(false);
    expect(body.codigo_activacion).toBe('111111');
    expect(body.codigo_activacion_expira).toBeTruthy();
  });

  it('GET de cliente inexistente → 404', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: '999999' }) });
    expect(res.status).toBe(404);
  });

  it('POST regenera el código aunque el anterior no haya vencido', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoPOST(req('POST', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.codigo_activacion).toMatch(/^\d{6}$/);
    expect(body.codigo_activacion).not.toBe('111111');
  });

  it('cuenta ya activada: GET no expone código y POST → 409', async () => {
    await cliente.update({ password_hash: 'hash-fake' });
    const token = await tokenPara(['ADMIN'], 2);

    const getRes = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const getBody = await getRes.json();
    expect(getBody.activada).toBe(true);
    expect(getBody.codigo_activacion).toBeNull();

    const postRes = await codigoPOST(req('POST', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    expect(postRes.status).toBe(409);
  });
});
