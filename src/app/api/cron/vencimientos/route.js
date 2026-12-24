import { NextResponse } from 'next/server';
import { QueryTypes } from 'sequelize';
import sequelize from '@/lib/db/sequelize';
import { VMembresiasVigentes, RegistroMembresia, Notificacion } from '@/lib/db/models';

const DIAS_AVISO_PROXIMO = 3;

function autorizado(request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) return true;
  return request.headers.get('authorization') === `Bearer ${secreto}`;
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

  let proximos = 0;
  const porVencer = await VMembresiasVigentes.findAll({ where: { dias_restantes: DIAS_AVISO_PROXIMO } });
  for (const m of porVencer) {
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

  let vencidas = 0;
  const vencidasAyer = await RegistroMembresia.findAll({
    where: { anulado: false, fecha_fin: ayer },
    include: [{ association: 'membresia' }],
  });
  for (const r of vencidasAyer) {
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

  return NextResponse.json({ proximos, vencidas });
}
