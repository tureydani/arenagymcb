import { Producto } from '@/lib/db/models';

let contador = 0;
const idsCreados: number[] = [];

export async function crearProductoDePrueba(
  opts: { precio: number; stock: number; precioMayoreo?: number; cantidadMayoreo?: number }
): Promise<{ id_producto: number }> {
  contador += 1;
  const producto = await Producto.create({
    nombre: `Producto de prueba ${Date.now()}-${contador}`,
    precio: opts.precio,
    stock: opts.stock,
    precio_mayoreo: opts.precioMayoreo ?? null,
    cantidad_mayoreo: opts.cantidadMayoreo ?? null,
    activo: true,
  });
  idsCreados.push(producto.get('id_producto') as number);
  return { id_producto: producto.get('id_producto') as number };
}

export async function limpiarProductosDePrueba(): Promise<void> {
  if (idsCreados.length === 0) return;
  await Producto.destroy({ where: { id_producto: idsCreados } });
  idsCreados.length = 0;
}
