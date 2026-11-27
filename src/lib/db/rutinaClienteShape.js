import { RegistroCumplimiento } from './models';

// Forma anidada compartida por GET /api/cliente/rutina-activa y
// GET /api/cliente/rutinas (spec §7.6): cada ejercicio trae su máquina y el
// último cumplimiento reportado, sin que el cliente tenga que encadenar
// llamadas.
export async function rutinaConCumplimiento(rutina) {
  const ejercicios = await Promise.all(
    rutina.ejercicios.map(async (ej) => {
      const ultimo = await RegistroCumplimiento.findOne({
        where: { id_rutina_ejercicio: ej.id_rutina_ejercicio },
        order: [['fecha', 'DESC']],
      });
      return {
        id_rutina_ejercicio: ej.id_rutina_ejercicio,
        dia: ej.dia,
        orden: ej.orden,
        ejercicio: ej.ejercicio,
        maquina: ej.maquina
          ? { id_maquina: ej.maquina.id_maquina, nombre: ej.maquina.nombre, grupo_muscular: ej.maquina.grupo_muscular }
          : null,
        series: ej.series,
        repeticiones: ej.repeticiones,
        descanso_seg: ej.descanso_seg,
        notas: ej.notas,
        ultimo_cumplimiento: ultimo
          ? { fecha: ultimo.fecha, completado: ultimo.completado, peso_usado_kg: ultimo.peso_usado_kg }
          : null,
      };
    })
  );

  return {
    id_rutina: rutina.id_rutina,
    nombre: rutina.nombre,
    objetivo: rutina.objetivo,
    estado: rutina.estado,
    fecha_inicio: rutina.fecha_inicio,
    fecha_fin: rutina.fecha_fin,
    ejercicios,
  };
}
