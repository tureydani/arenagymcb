import { consultarPlanes } from './planes';
import { consultarMaquinas } from './maquinas';
import { consultarProductos } from './productos';
import { derivarHumano } from './humano';

// Declaraciones en formato "function calling" de Gemini
// (tools.functionDeclarations en la llamada REST). Son solo consultas de
// catalogo publico (planes/maquinas/productos) mas la derivacion a un
// humano: el agente nunca debe tener una herramienta que consulte datos de
// un cliente especifico (membresia, pagos, asistencia), por diseno.
export const declaraciones = [
  {
    name: 'consultar_planes',
    description: 'Consulta el catalogo publico de planes/membresias activos del gimnasio (nombre, descripcion, duracion, precio, limite de asistencias).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'consultar_maquinas',
    description: 'Consulta el catalogo publico de maquinas activas y operativas del gimnasio (nombre, grupo muscular, descripcion).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'consultar_productos',
    description: 'Consulta el catalogo publico de productos activos a la venta (nombre, precio, precio de mayoreo, cantidad minima de mayoreo).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'derivar_humano',
    description: 'Deriva la conversacion actual a un humano de recepcion cuando el cliente pide hablar con una persona o pregunta algo personal (membresia, pagos, asistencia) que el agente no puede responder.',
    parameters: {
      type: 'OBJECT',
      properties: {
        motivo: {
          type: 'STRING',
          description: 'Motivo breve de la derivacion, en lenguaje natural.',
        },
      },
      required: ['motivo'],
    },
  },
];

// Dispatcher de herramientas: recibe el nombre que devuelve Gemini en el
// functionCall, los argumentos del modelo, y el contexto de la conversacion
// (id_conversacion), e inyecta ese contexto donde la herramienta lo necesita
// sin exponerlo como parametro que el modelo pueda inventar.
export async function ejecutarHerramienta(nombre, args, contexto) {
  switch (nombre) {
    case 'consultar_planes':
      return consultarPlanes();
    case 'consultar_maquinas':
      return consultarMaquinas();
    case 'consultar_productos':
      return consultarProductos();
    case 'derivar_humano':
      return derivarHumano(contexto.idConversacion, args.motivo);
    default:
      return { error: `herramienta_desconocida: ${nombre}` };
  }
}

export default ejecutarHerramienta;
