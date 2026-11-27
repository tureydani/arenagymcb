import sequelize from './sequelize';
import { Rutina, RutinaEjercicio, Notificacion } from './models';

// Única puerta de entrada para dejar una rutina como la ACTIVA de un
// cliente: la usan tanto la creación manual (POST /api/rutinas) como la
// revisión de una propuesta de IA aceptada/modificada (RN-12). Dentro de
// una transacción: archiva la ACTIVA anterior (si hay), crea la nueva con
// sus ejercicios, y notifica al cliente.
export async function asignarRutina({ id_cliente, id_entrenador, nombre, objetivo, fecha_inicio, ejercicios, origen = 'MANUAL', id_propuesta = null }) {
  return sequelize.transaction(async (t) => {
    await Rutina.update(
      { estado: 'ARCHIVADA', fecha_fin: sequelize.literal('hoy_bolivia()') },
      { where: { id_cliente, estado: 'ACTIVA' }, transaction: t }
    );

    const rutinaCreada = await Rutina.create(
      {
        id_cliente,
        id_entrenador,
        nombre,
        objetivo: objetivo || null,
        origen,
        id_propuesta,
        estado: 'ACTIVA',
        ...(fecha_inicio && { fecha_inicio }),
      },
      { transaction: t }
    );

    await RutinaEjercicio.bulkCreate(
      ejercicios.map((ej) => ({
        id_rutina: rutinaCreada.id_rutina,
        dia: ej.dia,
        orden: ej.orden,
        id_maquina: ej.id_maquina,
        ejercicio: ej.ejercicio || null,
        series: ej.series,
        repeticiones: ej.repeticiones,
        descanso_seg: ej.descanso_seg || null,
        notas: ej.notas || null,
      })),
      { transaction: t }
    );

    await Notificacion.create(
      {
        id_cliente,
        tipo: 'RUTINA_ASIGNADA',
        titulo: 'Nueva rutina asignada',
        mensaje: `Tu entrenador te asignó una nueva rutina: ${nombre}.`,
        clave_dedup: `RUTINA-ASIGNADA-${rutinaCreada.id_rutina}`,
      },
      { transaction: t }
    );

    return rutinaCreada;
  });
}
