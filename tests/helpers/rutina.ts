import { POST as rutinasPOST } from '@/app/api/rutinas/route';
import { Rutina, RutinaEjercicio } from '@/lib/db/models';

const ID_MAQUINA_DEFAULT = 3; // sembrada por scripts/seed.mjs, usada también en rutinas.asignacion.test.ts

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Crea una rutina real (vía el handler POST /api/rutinas, no el modelo
 * directo) para no duplicar las reglas de negocio de asignarRutina.js.
 * Devuelve el id de la rutina y el de su primer ejercicio.
 */
export async function crearRutinaDePrueba(
  idCliente: number,
  token: string,
  idMaquina: number = ID_MAQUINA_DEFAULT
): Promise<{ id_rutina: number; id_rutina_ejercicio: number }> {
  const res = await rutinasPOST(
    reqBody('http://x/api/rutinas', token, {
      id_cliente: idCliente,
      nombre: `Rutina de prueba ${Date.now()}`,
      ejercicios: [{ id_maquina: idMaquina, dia: 1, orden: 1, series: 3, repeticiones: 10 }],
    })
  );
  if (!res.ok) {
    throw new Error(`No se pudo crear la rutina de prueba (HTTP ${res.status})`);
  }
  const body = (await res.json()) as { id_rutina: number };
  const ejercicio = await RutinaEjercicio.findOne({ where: { id_rutina: body.id_rutina } });
  return { id_rutina: body.id_rutina, id_rutina_ejercicio: ejercicio!.get('id_rutina_ejercicio') as number };
}

export async function limpiarRutinaDePrueba(idRutina: number): Promise<void> {
  await RutinaEjercicio.destroy({ where: { id_rutina: idRutina } });
  await Rutina.destroy({ where: { id_rutina: idRutina } });
}
