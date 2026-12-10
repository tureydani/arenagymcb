import { describe, it, expect, afterAll } from 'vitest';
import { Membresia, Maquina, Producto } from '@/lib/db/models';
import { consultarPlanes } from '@/lib/gemini/atencionCliente/tools/planes';
import { consultarMaquinas } from '@/lib/gemini/atencionCliente/tools/maquinas';
import { consultarProductos } from '@/lib/gemini/atencionCliente/tools/productos';
import { derivarHumano } from '@/lib/gemini/atencionCliente/tools/humano';
import { ejecutarHerramienta } from '@/lib/gemini/atencionCliente/tools/index';
import { crearConversacionDePrueba, limpiarConversacionesDePrueba } from './helpers/conversacion';

const idsMembresia: number[] = [];
const idsMaquina: number[] = [];
const idsProducto: number[] = [];

afterAll(async () => {
  await limpiarConversacionesDePrueba();
  if (idsMembresia.length) await Membresia.destroy({ where: { id_membresia: idsMembresia } });
  if (idsMaquina.length) await Maquina.destroy({ where: { id_maquina: idsMaquina } });
  if (idsProducto.length) await Producto.destroy({ where: { id_producto: idsProducto } });
});

describe('herramientas publicas del agente de atencion al cliente', () => {
  it('consultarPlanes devuelve solo membresias activas', async () => {
    const activa = await Membresia.create({
      nombre: `Plan activo de prueba ${Date.now()}`,
      descripcion: 'Plan de prueba activo',
      duracion_dias: 30,
      precio: 500,
      limite_asistencias: 20,
      activo: true,
    });
    const inactiva = await Membresia.create({
      nombre: `Plan inactivo de prueba ${Date.now()}`,
      descripcion: 'Plan de prueba inactivo',
      duracion_dias: 30,
      precio: 500,
      limite_asistencias: 20,
      activo: false,
    });
    idsMembresia.push(activa.get('id_membresia') as number, inactiva.get('id_membresia') as number);

    const planes = await consultarPlanes();
    const nombres = planes.map((p) => p.nombre);

    expect(nombres).toContain(activa.get('nombre'));
    expect(nombres).not.toContain(inactiva.get('nombre'));
    const encontrado = planes.find((p) => p.nombre === activa.get('nombre'));
    expect(typeof encontrado!.precio).toBe('number');
  });

  it('consultarMaquinas excluye las no operativas', async () => {
    const operativa = await Maquina.create({
      nombre: `Maquina operativa de prueba ${Date.now()}`,
      grupo_muscular: 'Pecho',
      descripcion: 'Maquina de prueba operativa',
      operativa: true,
      activo: true,
    });
    const noOperativa = await Maquina.create({
      nombre: `Maquina no operativa de prueba ${Date.now()}`,
      grupo_muscular: 'Pecho',
      descripcion: 'Maquina de prueba no operativa',
      operativa: false,
      activo: true,
    });
    idsMaquina.push(operativa.get('id_maquina') as number, noOperativa.get('id_maquina') as number);

    const maquinas = await consultarMaquinas();
    const nombres = maquinas.map((m) => m.nombre);

    expect(nombres).toContain(operativa.get('nombre'));
    expect(nombres).not.toContain(noOperativa.get('nombre'));
  });

  it('consultarProductos excluye los inactivos', async () => {
    const activo = await Producto.create({
      nombre: `Producto activo de prueba ${Date.now()}`,
      precio: 50,
      stock: 10,
      precio_mayoreo: 40,
      cantidad_mayoreo: 5,
      activo: true,
    });
    const inactivo = await Producto.create({
      nombre: `Producto inactivo de prueba ${Date.now()}`,
      precio: 50,
      stock: 10,
      activo: false,
    });
    idsProducto.push(activo.get('id_producto') as number, inactivo.get('id_producto') as number);

    const productos = await consultarProductos();
    const nombres = productos.map((p) => p.nombre);

    expect(nombres).toContain(activo.get('nombre'));
    expect(nombres).not.toContain(inactivo.get('nombre'));
    const encontrado = productos.find((p) => p.nombre === activo.get('nombre'));
    expect(typeof encontrado!.precio).toBe('number');
    expect(typeof encontrado!.precio_mayoreo).toBe('number');
  });

  it('derivarHumano sobre una IA_ACTIVA la deja PENDIENTE_RECEPCION y devuelve true', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await derivarHumano(idConversacion, 'quiere hablar con alguien');

    expect(resultado).toBe(true);

    const actualizada = await (await import('@/lib/db/models')).Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
    expect(actualizada!.get('motivo_derivacion')).toBe('quiere hablar con alguien');
    expect(actualizada!.get('fecha_derivacion')).not.toBeNull();
  });

  it('derivarHumano sobre una conversacion que ya no esta IA_ACTIVA no la modifica y devuelve false', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'ATENDIDA_HUMANO' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await derivarHumano(idConversacion, 'motivo que no deberia aplicarse');

    expect(resultado).toBe(false);

    const sinCambios = await (await import('@/lib/db/models')).Conversacion.findByPk(idConversacion);
    expect(sinCambios!.get('estado')).toBe('ATENDIDA_HUMANO');
  });

  it('ejecutarHerramienta("derivar_humano", ...) delega a derivarHumano', async () => {
    const conversacion = await crearConversacionDePrueba({ estado: 'IA_ACTIVA' });
    const idConversacion = conversacion.get('id_conversacion') as number;

    const resultado = await ejecutarHerramienta(
      'derivar_humano',
      { motivo: 'quiere hablar con alguien' },
      { idConversacion }
    );

    expect(resultado).toBe(true);

    const actualizada = await (await import('@/lib/db/models')).Conversacion.findByPk(idConversacion);
    expect(actualizada!.get('estado')).toBe('PENDIENTE_RECEPCION');
  });

  it('ejecutarHerramienta con un nombre desconocido devuelve un error sin lanzar', async () => {
    const resultado = await ejecutarHerramienta('no_existe', {}, { idConversacion: 0 });

    expect(resultado).toEqual({ error: 'herramienta_desconocida: no_existe' });
  });
});
