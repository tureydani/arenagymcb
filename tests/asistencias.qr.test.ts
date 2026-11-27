import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SignJWT } from 'jose';
import { POST as qrPOST } from '@/app/api/asistencias/qr/route';
import { Cliente, RegistroMembresia, Asistencia } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

const ID_RECEPCION = 3;
const secret = () => new TextEncoder().encode(process.env.QR_ASISTENCIA_SECRET);

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function qrTokenPara(id_cliente: number, expSeconds?: number) {
  let builder = new SignJWT({ id_cliente }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt();
  builder = expSeconds
    ? builder.setExpirationTime(expSeconds)
    : builder.setExpirationTime('120s');
  return builder.sign(secret());
}

describe('POST /api/asistencias/qr', () => {
  let cliente: Cliente;
  let registro: RegistroMembresia;
  let staffToken: string;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Scan',
      apellido: 'Qr',
      telefono: '70000070',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: 1, registrado_por: 2 });
    staffToken = await tokenPara(['RECEPCION'], ID_RECEPCION);
  });

  afterAll(async () => {
    await Asistencia.destroy({ where: { id_cliente: cliente.id_cliente } });
    await registro.destroy();
    await cliente.destroy();
  });

  it('creates an asistencia with a valid token (201)', async () => {
    const qrToken = await qrTokenPara(cliente.id_cliente);
    const res = await qrPOST(reqBody('http://x/api/asistencias/qr', staffToken, { token: qrToken }));
    expect(res.status).toBe(201);
  });

  it('called twice the same day returns 409', async () => {
    const qrToken = await qrTokenPara(cliente.id_cliente);
    const res = await qrPOST(reqBody('http://x/api/asistencias/qr', staffToken, { token: qrToken }));
    expect(res.status).toBe(409);
  });

  it('an expired token returns 410', async () => {
    const yaVencido = Math.floor(Date.now() / 1000) - 10;
    const qrToken = await qrTokenPara(cliente.id_cliente, yaVencido);
    const res = await qrPOST(reqBody('http://x/api/asistencias/qr', staffToken, { token: qrToken }));
    expect(res.status).toBe(410);
  });

  it('a client with no vigente membership returns 409', async () => {
    const sinMembresia = await Cliente.create({
      nombre: 'Sin',
      apellido: 'Membresia',
      telefono: '70000071',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    const qrToken = await qrTokenPara(sinMembresia.id_cliente);
    const res = await qrPOST(reqBody('http://x/api/asistencias/qr', staffToken, { token: qrToken }));
    expect(res.status).toBe(409);
    await sinMembresia.destroy();
  });

  it('blocks ENTRENADOR (no permiso de asistencias.crear)', async () => {
    const token = await tokenPara(['ENTRENADOR'], 4);
    const qrToken = await qrTokenPara(cliente.id_cliente);
    const res = await qrPOST(reqBody('http://x/api/asistencias/qr', token, { token: qrToken }));
    expect(res.status).toBe(403);
  });
});
