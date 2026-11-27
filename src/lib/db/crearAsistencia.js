import { Asistencia, VMembresiasVigentes } from './models';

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

  try {
    return await Asistencia.create({
      id_cliente,
      id_registro: vigente.id_registro,
      metodo,
      id_personal,
      anulado: false,
    });
  } catch {
    throw new ErrorAsistencia('El cliente ya tiene una asistencia registrada hoy', 409);
  }
}
