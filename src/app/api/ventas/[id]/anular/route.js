import { NextResponse } from 'next/server';
import sequelize from '@/lib/db/sequelize';
import { Venta, DetalleVenta, Producto } from '@/lib/db/models';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';

class ErrorNegocio extends Error {}

// Venta mixta = varias filas de `ventas` compartiendo `id_grupo_venta`. Anular
// cualquier línea anula el grupo completo, en una transacción. Las filas del
// grupo se bloquean (SELECT ... FOR UPDATE) antes de decidir si ya estaban
// anuladas, para que dos anulaciones concurrentes del mismo grupo no
// disparen el evento de auditoría dos veces. El stock se repone leyendo
// `detalle_ventas` de todos los ids del grupo: solo la fila primaria tiene
// filas ahí, así que se repone una sola vez sin saber cuál es la primaria.
export async function PATCH(request, { params }) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'ventas', 'anular');
  if (prohibido) return prohibido;

  const { id } = await params;
  const { motivo } = await request.json();

  if (!motivo?.trim()) {
    return NextResponse.json({ error: 'El motivo es obligatorio' }, { status: 400 });
  }

  const ventaExistente = await Venta.findByPk(id);
  if (!ventaExistente) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const where = ventaExistente.id_grupo_venta
    ? { id_grupo_venta: ventaExistente.id_grupo_venta }
    : { id_venta: ventaExistente.id_venta };

  try {
    const ventas = await sequelize.transaction(async (t) => {
      const lineas = await Venta.findAll({ where, transaction: t, lock: t.LOCK.UPDATE });
      if (lineas.length === 0 || lineas.some((l) => l.anulado)) {
        throw new ErrorNegocio('No encontrado');
      }

      const idsGrupo = lineas.map((l) => l.id_venta);
      const detalles = await DetalleVenta.findAll({ where: { id_venta: idsGrupo }, transaction: t });
      for (const detalle of detalles) {
        const producto = await Producto.findByPk(detalle.id_producto, { transaction: t, lock: t.LOCK.UPDATE });
        if (producto) {
          await producto.update({ stock: producto.stock + detalle.cantidad }, { transaction: t });
        }
      }

      await Venta.update(
        { anulado: true, motivo_anulacion: motivo, anulado_por: payload.id_personal, anulado_at: new Date() },
        { where, transaction: t }
      );
      return Venta.findAll({ where, transaction: t });
    });

    if (!ventaExistente.id_grupo_venta) {
      return NextResponse.json(ventas[0]);
    }
    return NextResponse.json({ id_grupo_venta: ventaExistente.id_grupo_venta, ventas });
  } catch (err) {
    if (err instanceof ErrorNegocio) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    }
    throw err;
  }
}
