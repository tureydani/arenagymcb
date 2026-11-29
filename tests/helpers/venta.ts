import { Venta, DetalleVenta } from '@/lib/db/models';

const idsCreados: number[] = [];

export function registrarIdsVentaDePrueba(ids: number[]): void {
  idsCreados.push(...ids);
}

export async function limpiarVentasDePrueba(): Promise<void> {
  if (idsCreados.length === 0) return;
  await DetalleVenta.destroy({ where: { id_venta: idsCreados } });
  await Venta.destroy({ where: { id_venta: idsCreados } });
  idsCreados.length = 0;
}
