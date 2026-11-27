import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as resumenGET } from '@/app/api/cliente/asistencias/route';
import { GET as qrGET } from '@/app/api/cliente/asistencia-qr/route';
import { Cliente, RegistroMembresia, Asistencia } from '@/lib/db/models';
import { firmarTokenCliente } from '@/lib/auth/clienteAuth';

function req(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe('GET /api/cliente/asistencias', () => {
  let cliente: Cliente;
  let registro: RegistroMembresia;
  let asistencia: Asistencia;
  let token: string;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Asis',
      apellido: 'Tencia',
      telefono: '70000060',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    registro = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: 1, registrado_por: 2 });
    asistencia = await Asistencia.create({
      id_cliente: cliente.id_cliente,
      id_registro: registro.id_registro,
      metodo: 'MANUAL',
      id_personal: 3,
      anulado: false,
    });
    token = await firmarTokenCliente(cliente);
  });

  afterAll(async () => {
    await asistencia.destroy();
    await registro.destroy();
    await cliente.destroy();
  });

  it('shape: totalMes/totalHistorico/racha/ultimaVisita/diasDelMes', async () => {
    const res = await resumenGET(req('http://x/api/cliente/asistencias', token));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.totalHistorico).toBe(1);
    expect(body.racha).toBe(1);
    expect(body.ultimaVisita).toBeTruthy();
    expect(Array.isArray(body.diasDelMes)).toBe(true);
  });

  it('rejects without a cliente token', async () => {
    const res = await resumenGET(new Request('http://x/api/cliente/asistencias'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/cliente/asistencia-qr', () => {
  it('returns a token and expiraEnSegundos: 120', async () => {
    const cliente = await Cliente.create({
      nombre: 'Qr',
      apellido: 'Gen',
      telefono: '70000061',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
    });
    const token = await firmarTokenCliente(cliente);

    const res = await qrGET(req('http://x/api/cliente/asistencia-qr', token));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.token).toBeTruthy();
    expect(body.expiraEnSegundos).toBe(120);

    await cliente.destroy();
  });
});
