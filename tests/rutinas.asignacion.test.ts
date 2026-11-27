import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { POST as rutinasPOST } from '@/app/api/rutinas/route';
import { Cliente, Rutina, RutinaEjercicio, Notificacion } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

const ID_ENTRENADOR = 4;
const ID_MAQUINA = 3;

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/rutinas: archiva la anterior y notifica', () => {
  let cliente: Cliente;
  let token: string;
  let primeraRutina: Rutina;
  let segundaRutina: Rutina | null = null;

  beforeAll(async () => {
    cliente = await Cliente.create({ nombre: 'Asign', apellido: 'Rutina', telefono: '70000130', fecha_nacimiento: '1990-01-01', registrado_por: 2 });
    token = await tokenPara(['ENTRENADOR'], ID_ENTRENADOR);

    primeraRutina = await Rutina.create({ id_cliente: cliente.id_cliente, id_entrenador: ID_ENTRENADOR, nombre: 'Plan viejo', origen: 'MANUAL', estado: 'ACTIVA' });
  });

  afterAll(async () => {
    if (segundaRutina) {
      await RutinaEjercicio.destroy({ where: { id_rutina: segundaRutina.id_rutina } });
      await Notificacion.destroy({ where: { id_cliente: cliente.id_cliente } });
      await segundaRutina.destroy();
    }
    await primeraRutina.destroy();
    await cliente.destroy();
  });

  it('archives the old ACTIVA rutina, creates the new one ACTIVA, and notifies', async () => {
    const res = await rutinasPOST(
      reqBody('http://x/api/rutinas', token, {
        id_cliente: cliente.id_cliente,
        nombre: 'Plan nuevo',
        ejercicios: [{ id_maquina: ID_MAQUINA, dia: 1, orden: 1, series: 3, repeticiones: 10 }],
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    segundaRutina = await Rutina.findByPk(body.id_rutina);

    const vieja = await Rutina.findByPk(primeraRutina.id_rutina);
    expect(vieja!.estado).toBe('ARCHIVADA');
    expect(vieja!.fecha_fin).toBeTruthy();

    const nueva = await Rutina.findByPk(body.id_rutina);
    expect(nueva!.estado).toBe('ACTIVA');

    const notif = await Notificacion.findOne({ where: { id_cliente: cliente.id_cliente, tipo: 'RUTINA_ASIGNADA' } });
    expect(notif).toBeTruthy();
    expect(notif!.clave_dedup).toBe(`RUTINA-ASIGNADA-${body.id_rutina}`);
  });
});
