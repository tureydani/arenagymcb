import { describe, it, expect } from 'vitest';
import { Cliente } from '@/lib/db/models';

describe('Cliente model: security columns', () => {
  it('excludes codigo_activacion/intentos_fallidos/bloqueado_hasta from default scope', async () => {
    const cliente = await Cliente.create({
      nombre: 'Test',
      apellido: 'Migración',
      telefono: '70000001',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      codigo_activacion: '123456',
      codigo_activacion_expira: new Date(),
    });
    const leido = await Cliente.findByPk(cliente.id_cliente);
    expect(leido!.get('codigo_activacion')).toBeUndefined();
    expect(leido!.get('intentos_fallidos')).toBeUndefined();
    expect(leido!.get('bloqueado_hasta')).toBeUndefined();

    const sinScope = await Cliente.unscoped().findByPk(cliente.id_cliente);
    expect(sinScope!.get('codigo_activacion')).toBe('123456');

    await cliente.destroy();
  });
});
