import { NextResponse } from 'next/server';
import { Pago } from '@/lib/db/models';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import sequelize from '@/lib/db/sequelize';

class ErrorNegocio extends Error {}

// Pago mixto = varias filas de `pagos` compartiendo `id_grupo_pago`. Anular
// cualquier línea anula el grupo completo, en una transacción. Las filas del
// grupo se bloquean (SELECT ... FOR UPDATE) antes de decidir si ya estaban
// anuladas, para que dos anulaciones concurrentes del mismo grupo no
// disparen el evento de auditoría dos veces.
export async function PATCH(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'pagos', 'anular');
  if (prohibido) return prohibido;

  const { id } = await params;
  const { motivo } = await request.json();

  if (!motivo?.trim()) {
    return NextResponse.json({ error: 'El motivo es obligatorio' }, { status: 400 });
  }

  const pagoExistente = await Pago.findByPk(id);
  if (!pagoExistente) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const datosAnulacion = {
    anulado: true,
    motivo_anulacion: motivo,
    anulado_por: payload.id_personal,
    anulado_at: new Date(),
  };

  const where = pagoExistente.id_grupo_pago
    ? { id_grupo_pago: pagoExistente.id_grupo_pago }
    : { id_pago: pagoExistente.id_pago };

  try {
    const pagos = await sequelize.transaction(async (t) => {
      const lineas = await Pago.findAll({ where, transaction: t, lock: t.LOCK.UPDATE });
      if (lineas.length === 0 || lineas.some((l) => l.anulado)) {
        throw new ErrorNegocio('No encontrado');
      }

      await Pago.update(datosAnulacion, { where, transaction: t });
      return Pago.findAll({ where, transaction: t });
    });

    if (!pagoExistente.id_grupo_pago) {
      return NextResponse.json(pagos[0]);
    }
    return NextResponse.json({ id_grupo_pago: pagoExistente.id_grupo_pago, pagos });
  } catch (err) {
    if (err instanceof ErrorNegocio) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    }
    throw err;
  }
}
