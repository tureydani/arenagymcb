import { Auditoria } from '@/lib/db/models';

export async function limpiarAuditoriaDePrueba(entidad: string, idsEntidad: number[]): Promise<void> {
  if (idsEntidad.length === 0) return;
  await Auditoria.destroy({ where: { entidad, id_entidad: idsEntidad } });
}
