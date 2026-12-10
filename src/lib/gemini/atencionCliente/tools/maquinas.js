import { Maquina } from '@/lib/db/models';

// Catalogo publico de maquinas activas y operativas.
export async function consultarMaquinas() {
  const maquinas = await Maquina.findAll({ where: { activo: true, operativa: true } });

  return maquinas.map((m) => ({
    nombre: m.get('nombre'),
    grupo_muscular: m.get('grupo_muscular'),
    descripcion: m.get('descripcion'),
  }));
}

export default consultarMaquinas;
