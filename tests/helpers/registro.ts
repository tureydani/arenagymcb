import { Cliente, Membresia, RegistroMembresia } from '@/lib/db/models';

let contador = 0;

export async function crearRegistroDePrueba(idPersonal: number): Promise<{ id_registro: number }> {
  contador += 1;
  const telefono = `7${String(Date.now()).slice(-7)}${String(contador).padStart(2, '0')}`.slice(0, 15);
  const cliente = await Cliente.create({
    nombre: 'Test',
    apellido: `Cliente-${Date.now()}`,
    telefono,
    fecha_nacimiento: '1990-01-01',
    activo: true,
    registrado_por: idPersonal,
  });
  const membresia = await Membresia.create({
    nombre: `Plan de prueba ${Date.now()}-${contador}`,
    duracion_dias: 30,
    precio: 100,
    activo: true,
  });
  const registro = await RegistroMembresia.create({
    id_cliente: cliente.get('id_cliente'),
    id_membresia: membresia.get('id_membresia'),
    registrado_por: idPersonal,
  });
  return { id_registro: registro.get('id_registro') as number };
}
