import { describe, it, expect } from 'vitest';
import { Cliente, Notificacion } from '@/lib/db/models';

describe('Notificacion model: new tipo values', () => {
  it('accepts MEMBRESIA_REGISTRADA and ASISTENCIA_LIMITE', async () => {
    const cliente = await Cliente.create({
      nombre: 'Migracion', apellido: 'Notificaciones', telefono: '70009001',
      fecha_nacimiento: '1990-01-01', registrado_por: 2,
    });
    const a = await Notificacion.create({
      id_cliente: cliente.id_cliente, tipo: 'MEMBRESIA_REGISTRADA',
      titulo: 't', mensaje: 'm', clave_dedup: 'TEST-MIG-A',
    });
    const b = await Notificacion.create({
      id_cliente: cliente.id_cliente, tipo: 'ASISTENCIA_LIMITE',
      titulo: 't', mensaje: 'm', clave_dedup: 'TEST-MIG-B',
    });
    expect(a.get('tipo')).toBe('MEMBRESIA_REGISTRADA');
    expect(b.get('tipo')).toBe('ASISTENCIA_LIMITE');
    await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
    await cliente.destroy();
  });
});
