import { describe, it, expect } from 'vitest';
import { randomUUID } from 'crypto';
import { Venta } from '@/lib/db/models';
import { tokenPara } from '../helpers/auth';
import { abrirJornadaDePrueba } from '../helpers/jornada';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';

const ID_ADMIN = 2;

describe('Venta model: id_grupo_venta', () => {
  it('acepta y devuelve id_grupo_venta', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const grupo = randomUUID();
      const venta = await Venta.create({
        id_jornada, canal_cobro: 'EFECTIVO', total: 10, id_personal: ID_ADMIN,
        id_grupo_venta: grupo, anulado: false,
      });
      const leida = await Venta.findByPk(venta.get('id_venta'));
      expect(leida!.get('id_grupo_venta')).toBe(grupo);
      await venta.destroy();
    } finally {
      await cerrarPATCH(
        new Request(`http://localhost/api/jornadas-caja/${id_jornada}/cerrar`, {
          method: 'PATCH',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ efectivo_contado: 0 }),
        }),
        { params: Promise.resolve({ id: String(id_jornada) }) }
      );
    }
  });
});
