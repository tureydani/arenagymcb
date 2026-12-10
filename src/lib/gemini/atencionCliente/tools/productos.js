import { Producto } from '@/lib/db/models';

// Catalogo publico de productos activos.
export async function consultarProductos() {
  const productos = await Producto.findAll({ where: { activo: true } });

  return productos.map((p) => ({
    nombre: p.get('nombre'),
    precio: Number(p.get('precio')),
    precio_mayoreo: p.get('precio_mayoreo') === null ? null : Number(p.get('precio_mayoreo')),
    cantidad_mayoreo: p.get('cantidad_mayoreo'),
  }));
}

export default consultarProductos;
