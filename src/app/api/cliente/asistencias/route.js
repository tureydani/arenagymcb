import { NextResponse } from 'next/server';
import { Op } from 'sequelize';
import { Asistencia } from '@/lib/db/models';
import { verificarAuthCliente } from '@/lib/auth/clienteAuth';

function mesBolivia() {
  // RN-15: toda fecha de negocio en America/La_Paz, no en la del servidor.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit' }).format(
    new Date()
  );
}

function diferenciaDias(masReciente, masAntigua) {
  return Math.round((Date.parse(`${masReciente}T00:00:00Z`) - Date.parse(`${masAntigua}T00:00:00Z`)) / 86_400_000);
}

export async function GET(request) {
  const payload = await verificarAuthCliente(request);
  if (!payload) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const mes = searchParams.get('mes') || mesBolivia();

  const asistencias = await Asistencia.findAll({
    where: { id_cliente: payload.id_cliente, anulado: false },
    order: [['fecha', 'DESC']],
    attributes: ['fecha'],
  });

  const fechas = asistencias.map((a) => a.fecha);
  const diasDelMes = fechas.filter((f) => f.startsWith(mes));

  let racha = fechas.length > 0 ? 1 : 0;
  for (let i = 1; i < fechas.length; i++) {
    if (diferenciaDias(fechas[i - 1], fechas[i]) === 1) racha++;
    else break;
  }

  return NextResponse.json({
    mes,
    totalMes: diasDelMes.length,
    totalHistorico: fechas.length,
    racha,
    ultimaVisita: fechas[0] || null,
    diasDelMes,
  });
}
