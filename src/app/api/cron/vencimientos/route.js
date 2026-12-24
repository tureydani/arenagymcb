import { NextResponse } from 'next/server';
import { QueryTypes, Op } from 'sequelize';
import sequelize from '@/lib/db/sequelize';
import { VMembresiasVigentes, RegistroMembresia, Notificacion } from '@/lib/db/models';

const DIAS_AVISO_PROXIMO = 3;

function autorizado(request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) return true;
  return request.headers.get('authorization') === `Bearer ${secreto}`;
}

// Un cliente que ya renovó tiene otro registro (no anulado) con fecha_fin
// posterior a la del registro candidato: ese candidato ya quedó obsoleto y
// no debe generar un aviso de "por vencer" ni "vencida".
async function yaRenovo(id_cliente, fecha_fin) {
  const otros = await RegistroMembresia.count({
    where: { id_cliente, anulado: false, fecha_fin: { [Op.gt]: fecha_fin } },
  });
  return otros > 0;
}

function restarUnDia(fechaIso) {
  const d = new Date(`${fechaIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Corre una vez al día (ver vercel.json): genera los avisos de vencimiento
// que v_membresias_vigentes y registro_membresias ya permiten calcular, pero
// que ningún evento de la app dispara por sí solo. Idempotente vía
// clave_dedup (findOrCreate), así que un reintento de Vercel Cron no duplica.
export async function GET(request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const [{ hoy }] = await sequelize.query('SELECT hoy_bolivia() AS hoy', { type: QueryTypes.SELECT });
  const ayer = restarUnDia(String(hoy));

  const errores = [];
  let proximos = 0;
  try {
    const porVencer = await VMembresiasVigentes.findAll({ where: { dias_restantes: DIAS_AVISO_PROXIMO } });
    for (const m of porVencer) {
      if (await yaRenovo(m.id_cliente, m.fecha_fin)) continue;
      const clave_dedup = `VENC-${DIAS_AVISO_PROXIMO}D-${m.id_registro}`;
      const [, creado] = await Notificacion.findOrCreate({
        where: { clave_dedup },
        defaults: {
          id_cliente: m.id_cliente,
          tipo: 'VENCIMIENTO_PROXIMO',
          titulo: 'Tu membresía está por vencer',
          mensaje: `Tu plan ${m.plan} vence el ${m.fecha_fin}. Renueva para no perder tu acceso.`,
          clave_dedup,
        },
      });
      if (creado) proximos += 1;
    }
  } catch (err) {
    console.error('[cron/vencimientos] fallo en el pase VENCIMIENTO_PROXIMO:', err);
    errores.push('VENCIMIENTO_PROXIMO');
  }

  let vencidas = 0;
  try {
    const vencidasAyer = await RegistroMembresia.findAll({
      where: { anulado: false, fecha_fin: ayer },
      include: [{ association: 'membresia' }],
    });
    for (const r of vencidasAyer) {
      if (await yaRenovo(r.id_cliente, r.fecha_fin)) continue;
      const clave_dedup = `VENCIDA-${r.id_registro}`;
      const [, creado] = await Notificacion.findOrCreate({
        where: { clave_dedup },
        defaults: {
          id_cliente: r.id_cliente,
          tipo: 'MEMBRESIA_VENCIDA',
          titulo: 'Tu membresía venció',
          mensaje: `Tu plan ${r.membresia.nombre} venció el ${r.fecha_fin}. Visítanos para renovarlo.`,
          clave_dedup,
        },
      });
      if (creado) vencidas += 1;
    }
  } catch (err) {
    console.error('[cron/vencimientos] fallo en el pase MEMBRESIA_VENCIDA:', err);
    errores.push('MEMBRESIA_VENCIDA');
  }

  return NextResponse.json({ proximos, vencidas, errores });
}
