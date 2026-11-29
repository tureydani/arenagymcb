import { Cliente, Membresia, RegistroMembresia, Pago } from '@/lib/db/models';

let contador = 0;
const idsClientesCreados: number[] = [];
const idsMembresiasCreadas: number[] = [];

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
  idsClientesCreados.push(cliente.get('id_cliente') as number);
  idsMembresiasCreadas.push(membresia.get('id_membresia') as number);
  return { id_registro: registro.get('id_registro') as number };
}

// Los registros/pagos/membresías de prueba que un test crea no se borran al
// final de cada `it` (varios tests reabren la misma jornada). Este helper se
// llama una vez por archivo en un `afterAll` para no dejar basura acumulándose
// en la base de datos compartida de desarrollo.
export async function limpiarRegistrosDePrueba(): Promise<void> {
  if (idsClientesCreados.length === 0) return;
  const registros = await RegistroMembresia.findAll({ where: { id_cliente: idsClientesCreados } });
  const idsRegistros = registros.map((r) => r.get('id_registro'));
  if (idsRegistros.length > 0) {
    await Pago.destroy({ where: { id_registro: idsRegistros } });
  }
  await RegistroMembresia.destroy({ where: { id_cliente: idsClientesCreados } });
  await Cliente.destroy({ where: { id_cliente: idsClientesCreados } });
  await Membresia.destroy({ where: { id_membresia: idsMembresiasCreadas } });
  idsClientesCreados.length = 0;
  idsMembresiasCreadas.length = 0;
}
