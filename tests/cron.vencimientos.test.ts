import { describe, it, expect, afterEach, vi } from 'vitest';
import { GET as cronGET } from '@/app/api/cron/vencimientos/route';
import { Cliente, Membresia, RegistroMembresia, Notificacion, VMembresiasVigentes } from '@/lib/db/models';

function req(headers: Record<string, string> = {}) {
  return new Request('http://x/api/cron/vencimientos', { headers });
}

async function crearClienteConRegistro(sufijo: string, diasFinDesdeHoy: number) {
  const cliente = await Cliente.create({
    nombre: 'Cron', apellido: sufijo, telefono: `7006${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
    fecha_nacimiento: '1990-01-01', registrado_por: 2,
  });
  const membresia = await Membresia.create({ nombre: `Plan ${sufijo}`, duracion_dias: 30, precio: 50, activo: true });
  const hoy = new Date();
  // duracion_dias es 30; el trigger fn_registro_membresia_snapshot calcula
  // fecha_fin = fecha_inicio + (duracion_dias - 1), así que para que
  // fecha_fin caiga en "hoy + diasFinDesdeHoy" hay que restar (30 - 1).
  const fechaInicio = new Date(hoy); fechaInicio.setUTCDate(hoy.getUTCDate() - 29 + diasFinDesdeHoy);
  const registro = await RegistroMembresia.create({
    id_cliente: cliente.id_cliente, id_membresia: membresia.id_membresia, registrado_por: 2,
    fecha_inicio: fechaInicio.toISOString().slice(0, 10),
  });
  return { cliente, membresia, registro };
}

describe('GET /api/cron/vencimientos', () => {
  afterEach(async () => {
    delete process.env.CRON_SECRET;
  });

  it('crea VENCIMIENTO_PROXIMO para registros con 3 días restantes', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('Proximo', 3);
    try {
      const res = await cronGET(req());
      expect(res.status).toBe(200);
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'VENCIMIENTO_PROXIMO' } });
      expect(notif!.get('clave_dedup')).toBe(`VENC-3D-${registro.id_registro}`);
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('NO crea VENCIMIENTO_PROXIMO para un registro anulado, aunque sus fechas calcen', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('ProximoAnulado', 3);
    await registro.update({ anulado: true, motivo_anulacion: 'x', anulado_por: 2, anulado_at: new Date() });
    try {
      await cronGET(req());
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'VENCIMIENTO_PROXIMO' } });
      expect(notif).toBeNull();
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('no duplica MEMBRESIA_VENCIDA si se ejecuta dos veces', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('VencidaDoble', -1);
    try {
      await cronGET(req());
      await cronGET(req());
      const total = await Notificacion.count({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_VENCIDA' } });
      expect(total).toBe(1);
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('crea MEMBRESIA_VENCIDA para registros vencidos ayer, pero no para uno anulado', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('Vencida', -1);
    const anulado = await crearClienteConRegistro('VencidaAnulada', -1);
    await anulado.registro.update({ anulado: true, motivo_anulacion: 'x', anulado_por: 2, anulado_at: new Date() });
    try {
      await cronGET(req());
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_VENCIDA' } });
      expect(notif!.get('clave_dedup')).toBe(`VENCIDA-${registro.id_registro}`);
      const notifAnulada = await Notificacion.findOne({ where: { id_cliente: anulado.cliente.id_cliente, tipo: 'MEMBRESIA_VENCIDA' } });
      expect(notifAnulada).toBeNull();
    } finally {
      await Notificacion.destroy({ where: { id_cliente: [cliente.id_cliente, anulado.cliente.id_cliente] } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
      await anulado.registro.destroy(); await anulado.membresia.destroy(); await anulado.cliente.destroy();
    }
  });

  it('no duplica avisos si se ejecuta dos veces', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('Doble', 3);
    try {
      await cronGET(req());
      await cronGET(req());
      const total = await Notificacion.count({ where: { id_cliente: cliente.id_cliente, tipo: 'VENCIMIENTO_PROXIMO' } });
      expect(total).toBe(1);
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('si el pase de VENCIMIENTO_PROXIMO falla, el pase de MEMBRESIA_VENCIDA igual corre', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('ProximoFalla', -1);
    const spy = vi.spyOn(VMembresiasVigentes, 'findAll').mockRejectedValueOnce(new Error('fallo simulado'));
    try {
      const res = await cronGET(req());
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.errores.length).toBeGreaterThan(0);
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_VENCIDA' } });
      expect(notif).toBeTruthy();
    } finally {
      spy.mockRestore();
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('no avisa vencimiento próximo si el cliente ya renovó (tiene otro registro vigente con fecha_fin posterior)', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('YaRenovoProximo', 3);
    const renovacion = await Membresia.create({ nombre: 'Plan YaRenovoProximoNuevo', duracion_dias: 30, precio: 50, activo: true });
    const registroNuevo = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: renovacion.id_membresia, registrado_por: 2 });
    try {
      await cronGET(req());
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'VENCIMIENTO_PROXIMO' } });
      expect(notif).toBeNull();
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registroNuevo.destroy(); await renovacion.destroy();
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('no avisa membresía vencida si el cliente ya renovó (tiene otro registro vigente con fecha_fin posterior)', async () => {
    const { cliente, membresia, registro } = await crearClienteConRegistro('YaRenovoVencida', -1);
    const renovacion = await Membresia.create({ nombre: 'Plan YaRenovoVencidaNuevo', duracion_dias: 30, precio: 50, activo: true });
    const registroNuevo = await RegistroMembresia.create({ id_cliente: cliente.id_cliente, id_membresia: renovacion.id_membresia, registrado_por: 2 });
    try {
      await cronGET(req());
      const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_VENCIDA' } });
      expect(notif).toBeNull();
    } finally {
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await registroNuevo.destroy(); await renovacion.destroy();
      await registro.destroy(); await membresia.destroy(); await cliente.destroy();
    }
  });

  it('con CRON_SECRET configurado, rechaza sin el header correcto (401) y acepta con él (200)', async () => {
    process.env.CRON_SECRET = 'secreto-de-prueba';
    const sinHeader = await cronGET(req());
    expect(sinHeader.status).toBe(401);
    const conHeader = await cronGET(req({ authorization: 'Bearer secreto-de-prueba' }));
    expect(conHeader.status).toBe(200);
  });
});
