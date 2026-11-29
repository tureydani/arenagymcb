import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import sequelize from '@/lib/db/sequelize';
import { Venta, DetalleVenta, Producto, JornadaCaja } from '@/lib/db/models';
import { listarVentasAgrupadas } from '@/lib/db/listarVentasAgrupadas';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';
import { CANALES_COBRO } from '@/lib/canalesCobro';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'ventas', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q');
  const idJornada = searchParams.get('id_jornada');

  const resultado = await listarVentasAgrupadas({
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    q,
    idJornada,
  });
  return NextResponse.json(resultado);
}

function validarLineaVenta(linea) {
  if (!linea || !(Number(linea.monto) > 0)) {
    return 'Cada línea necesita un monto mayor a 0';
  }
  if (!CANALES_COBRO.includes(linea.canal_cobro)) {
    return 'Canal de cobro inválido';
  }
  const centavos = Number(linea.monto) * 100;
  if (Math.abs(centavos - Math.round(centavos)) > 1e-6) {
    return 'Cada línea admite a lo sumo 2 decimales';
  }
  return null;
}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'ventas', 'crear');
  if (prohibido) return prohibido;

  const body = await request.json();
  const { id_cliente, canal_cobro, items, lineas } = body;

  // Venta mixta: varias líneas {canal_cobro, monto} que comparten un mismo
  // id_grupo_venta (ver arena_gym_schema.sql). La suma de las líneas debe
  // igualar el total real de los productos, calculado en el servidor.
  if (lineas !== undefined) {
    if (!Array.isArray(lineas) || lineas.length < 2) {
      return NextResponse.json({ error: 'Una venta mixta necesita al menos 2 líneas' }, { status: 400 });
    }
    for (const linea of lineas) {
      const error = validarLineaVenta(linea);
      if (error) {
        return NextResponse.json({ error }, { status: 400 });
      }
    }
  } else if (!CANALES_COBRO.includes(canal_cobro)) {
    return NextResponse.json({ error: 'Canal de cobro inválido' }, { status: 400 });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: 'La venta debe tener al menos un producto' }, { status: 400 });
  }
  for (const item of items) {
    if (!item.id_producto || !item.cantidad || Number(item.cantidad) <= 0) {
      return NextResponse.json({ error: 'Cada ítem necesita un producto y una cantidad mayor a 0' }, { status: 400 });
    }
  }

  const jornadaAbierta = await JornadaCaja.findOne({ where: { estado: 'ABIERTA' } });
  if (!jornadaAbierta) {
    return NextResponse.json({ error: 'No hay una jornada de caja abierta' }, { status: 409 });
  }

  try {
    const resultado = await sequelize.transaction(async (t) => {
      let total = 0;
      const detallesAInsertar = [];

      for (const item of items) {
        const producto = await Producto.findByPk(item.id_producto, { transaction: t, lock: t.LOCK.UPDATE });
        if (!producto || !producto.activo) {
          throw new ErrorNegocio(`El producto ${item.id_producto} no existe o está inactivo`);
        }
        const cantidad = Number(item.cantidad);
        if (producto.stock < cantidad) {
          throw new ErrorNegocio(`Stock insuficiente de "${producto.nombre}" (disponible: ${producto.stock})`);
        }

        const esMayoreo = Boolean(producto.cantidad_mayoreo && cantidad >= producto.cantidad_mayoreo);
        const precioUnitario = esMayoreo ? producto.precio_mayoreo : producto.precio;
        total += Number(precioUnitario) * cantidad;

        await producto.update({ stock: producto.stock - cantidad }, { transaction: t });

        detallesAInsertar.push({
          id_producto: producto.id_producto,
          cantidad,
          precio_unitario: precioUnitario,
          es_mayoreo: esMayoreo,
        });
      }

      if (lineas !== undefined) {
        const sumaLineas = lineas.reduce((acc, l) => acc + Number(l.monto), 0);
        if (Math.round(sumaLineas * 100) !== Math.round(total * 100)) {
          throw new ErrorValidacionLineas('La suma de las líneas no coincide con el total de los productos');
        }

        const idGrupoVenta = randomUUID();
        const ventasCreadas = [];
        for (const linea of lineas) {
          const ventaCreada = await Venta.create(
            {
              id_jornada: jornadaAbierta.id_jornada,
              id_cliente: id_cliente || null,
              id_grupo_venta: idGrupoVenta,
              canal_cobro: linea.canal_cobro,
              total: linea.monto,
              id_personal: payload.id_personal,
              anulado: false,
            },
            { transaction: t }
          );
          ventasCreadas.push(ventaCreada);
        }

        await DetalleVenta.bulkCreate(
          detallesAInsertar.map((d) => ({ ...d, id_venta: ventasCreadas[0].id_venta })),
          { transaction: t }
        );

        return { id_grupo_venta: idGrupoVenta, ventas: ventasCreadas };
      }

      const ventaCreada = await Venta.create(
        {
          id_jornada: jornadaAbierta.id_jornada,
          id_cliente: id_cliente || null,
          canal_cobro,
          total,
          id_personal: payload.id_personal,
          anulado: false,
        },
        { transaction: t }
      );

      await DetalleVenta.bulkCreate(
        detallesAInsertar.map((d) => ({ ...d, id_venta: ventaCreada.id_venta })),
        { transaction: t }
      );

      return ventaCreada;
    });

    return NextResponse.json(resultado, { status: 201 });
  } catch (err) {
    if (err instanceof ErrorValidacionLineas) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ErrorNegocio) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return respuestaErrorDb(err, 'No se pudo registrar la venta');
  }
}

class ErrorNegocio extends Error {}
class ErrorValidacionLineas extends Error {}
