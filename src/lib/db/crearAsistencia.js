import { Asistencia, VMembresiasVigentes, Notificacion } from './models';

export class ErrorAsistencia extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// Única puerta de entrada para crear una asistencia, sin importar el canal
// (manual desde el panel, o QR escaneado por el Recepcionista): valida
// membresía vigente y límite de accesos, y deja que la restricción
// uq_asistencia_dia de la base resuelva la regla "una por día".
export async function crearAsistencia({ id_cliente, metodo, id_personal }) {
  const vigente = await VMembresiasVigentes.findOne({ where: { id_cliente } });
  if (!vigente) {
    throw new ErrorAsistencia('El cliente no tiene una membresía vigente', 409);
  }
  if (vigente.limite_asistencias && vigente.asistencias_usadas >= vigente.limite_asistencias) {
    throw new ErrorAsistencia('El cliente ya alcanzó el límite de asistencias de su plan', 409);
  }

  let asistencia;
  try {
    asistencia = await Asistencia.create({
      id_cliente,
      id_registro: vigente.id_registro,
      metodo,
      id_personal,
      anulado: false,
    });
  } catch {
    throw new ErrorAsistencia('El cliente ya tiene una asistencia registrada hoy', 409);
  }

  if (vigente.limite_asistencias) {
    // asistencias_usadas viene de un count(*) (bigint) en la vista; pg lo
    // entrega como string, y sin Number() la suma de abajo concatena texto
    // en vez de sumar.
    const restantes = vigente.limite_asistencias - (Number(vigente.asistencias_usadas) + 1);
    if (restantes === 0 || restantes === 1) {
      try {
        await Notificacion.findOrCreate({
          where: { clave_dedup: `ASIST-LIM-${restantes}-${vigente.id_registro}` },
          defaults: {
            id_cliente,
            tipo: 'ASISTENCIA_LIMITE',
            titulo: restantes === 0 ? 'Alcanzaste el límite de tu plan' : 'Te queda 1 acceso',
            mensaje: restantes === 0
              ? 'Usaste todos los accesos de tu plan. Renueva para seguir entrenando.'
              : 'Te queda 1 acceso en tu plan. Después de usarlo, renueva para seguir entrenando.',
            clave_dedup: `ASIST-LIM-${restantes}-${vigente.id_registro}`,
          },
        });
      } catch (err) {
        // La asistencia ya quedó registrada; el aviso es secundario al check-in.
        console.error('[crearAsistencia] no se pudo crear el aviso ASISTENCIA_LIMITE:', err);
      }
    }
  }

  return asistencia;
}
