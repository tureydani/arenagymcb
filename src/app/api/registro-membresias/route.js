import { NextResponse } from 'next/server';
import sequelize from '@/lib/db/sequelize';
import { RegistroMembresia, VMembresiasVigentes, Pago, JornadaCaja, Membresia, Notificacion } from '@/lib/db/models';
import { listarPaginado } from '@/lib/db/listarPaginado';
import { verificarAuthPersonal, exigirPermiso } from '@/lib/auth/personalAuth';
import { respuestaErrorDb } from '@/lib/db/errores';
import { CANALES_COBRO } from '@/lib/canalesCobro';

export async function GET(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'inscripciones', 'ver');
  if (prohibido) return prohibido;

  const { searchParams } = new URL(request.url);
  const resultado = await listarPaginado(VMembresiasVigentes, {
    page: searchParams.get('page'),
    limit: searchParams.get('limit'),
    q: searchParams.get('q'),
    camposBusqueda: ['nombre', 'apellido', 'telefono'],
    order: [['fecha_fin', 'ASC']],
  });
  return NextResponse.json(resultado);
}

class ErrorNegocio extends Error {}

export async function POST(request) {
  const payload = await verificarAuthPersonal(request);
  const prohibido = exigirPermiso(payload, 'inscripciones', 'crear');
  if (prohibido) return prohibido;

  const body = await request.json();
  const { id_cliente, id_membresia, fecha_inicio, pago } = body;

  if (!id_cliente || !id_membresia) {
    return NextResponse.json({ error: 'Cliente y plan son obligatorios' }, { status: 400 });
  }

  if (pago) {
    if (pago.monto === undefined || pago.monto === null || Number(pago.monto) <= 0) {
      return NextResponse.json({ error: 'El monto del pago debe ser mayor a 0' }, { status: 400 });
    }
    if (!CANALES_COBRO.includes(pago.canal_cobro)) {
      return NextResponse.json({ error: 'Canal de cobro inválido' }, { status: 400 });
    }
  }

  try {
    const resultado = await sequelize.transaction(async (t) => {
      // fecha_fin, precio y limite_asistencias los completa el trigger
      // fn_registro_membresia_snapshot al insertar.
      const registro = await RegistroMembresia.create(
        {
          id_cliente,
          id_membresia,
          ...(fecha_inicio && { fecha_inicio }),
          registrado_por: payload.id_personal,
        },
        { transaction: t }
      );

      const plan = await Membresia.findByPk(id_membresia, { transaction: t });
      await Notificacion.findOrCreate({
        where: { clave_dedup: `INSCRIPCION-${registro.id_registro}` },
        defaults: {
          id_cliente,
          tipo: 'MEMBRESIA_REGISTRADA',
          titulo: '¡Membresía registrada!',
          mensaje: `Tu plan ${plan.nombre} quedó activo hasta el ${registro.fecha_fin}.`,
          clave_dedup: `INSCRIPCION-${registro.id_registro}`,
        },
        transaction: t,
      });

      let pagoCreado = null;
      if (pago) {
        const jornadaAbierta = await JornadaCaja.findOne({ where: { estado: 'ABIERTA' }, transaction: t });
        if (!jornadaAbierta) {
          throw new ErrorNegocio('No hay una jornada de caja abierta. Abre una jornada en Caja antes de cobrar la inscripción.');
        }

        pagoCreado = await Pago.create(
          {
            id_registro: registro.id_registro,
            id_jornada: jornadaAbierta.id_jornada,
            monto: pago.monto,
            canal_cobro: pago.canal_cobro,
            id_personal: payload.id_personal,
            observaciones: pago.observaciones || null,
            anulado: false,
          },
          { transaction: t }
        );
      }

      return { registro, pago: pagoCreado };
    });

    return NextResponse.json(resultado, { status: 201 });
  } catch (err) {
    if (err instanceof ErrorNegocio) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return respuestaErrorDb(err, 'No se pudo registrar la membresía');
  }
}
