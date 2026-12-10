import { Membresia } from '@/lib/db/models';

// Catalogo publico de membresias activas. No depende de ningun cliente ni
// expone datos personales: el bot no debe poder consultar la membresia de
// una persona en particular.
export async function consultarPlanes() {
  const membresias = await Membresia.findAll({ where: { activo: true } });

  return membresias.map((m) => ({
    nombre: m.get('nombre'),
    descripcion: m.get('descripcion'),
    duracion_dias: m.get('duracion_dias'),
    precio: Number(m.get('precio')),
    limite_asistencias: m.get('limite_asistencias'),
  }));
}

export default consultarPlanes;
