import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaraciones, ejecutarHerramienta } from './tools/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function leerConfig(nombre) {
  return JSON.parse(readFileSync(path.join(__dirname, 'config', nombre), 'utf-8'));
}

const system = leerConfig('system.json');
const knowledge = leerConfig('knowledge.json');
const rules = leerConfig('rules.json');

// Arma la instruccion de sistema para Gemini a partir de la configuracion
// de Arena Gym (nombre/rol/tono, horarios/ubicacion, reglas de negocio). A
// diferencia del proyecto viejo, aqui no hay nada sobre vincular cuentas de
// cliente ni datos personales: ese tema esta cubierto por la regla de
// "nunca responder lo personal, siempre derivar".
function construirInstruccionSistema() {
  const partes = [
    `Eres ${system.nombre}, ${system.rol}.`,
    `Respondes en espanol, para clientes de Arena Gym en ${system.ubicacion}.`,
    `Tono: ${system.tono.join(', ')}.`,
  ];

  if (system.comportamiento?.usar_emojis) partes.push('Puedes usar emojis con moderacion.');
  if (system.comportamiento?.respuestas_cortas) partes.push('Responde de forma breve y directa.');
  if (system.comportamiento?.evitar_lenguaje_tecnico) partes.push('Evita lenguaje tecnico o rebuscado.');

  partes.push(`Horario de atencion: ${knowledge.horarios}. Ubicacion: ${knowledge.ubicacion}.`);
  partes.push('Reglas que debes seguir siempre:');
  for (const regla of rules.reglas) {
    partes.push(`- ${regla}`);
  }

  return partes.join('\n');
}

// Palabras que, si aparecen en el mensaje del cliente, obligan a derivar a
// un humano sin que el agente intente responder: pedidos de hablar con una
// persona y cualquier cosa sobre cuenta/membresia/pagos/asistencia. Esta
// lista tiene prioridad sobre las palabras de catalogo (plan/precio/etc.)
// porque la restriccion de no responder lo personal no es negociable.
const PALABRAS_DERIVACION = [
  'hablar con alguien',
  'hablar con una persona',
  'persona',
  'recepcion',
  'recepción',
  'administrador',
  'humano',
  'membresia',
  'membresía',
  'pago',
  'pagos',
  'asistencia',
  'asistencias',
];

function formatearPlanes(planes) {
  if (!planes || planes.length === 0) {
    return 'Por ahora no tengo planes para mostrarte. Si quieres, te conecto con recepcion para mas detalles. 🙏';
  }
  const lista = planes.map((p) => `• ${p.nombre}: Bs ${p.precio} (${p.duracion_dias} dias)`).join('\n');
  return `Estos son nuestros planes disponibles:\n${lista} 💪`;
}

function formatearMaquinas(maquinas) {
  if (!maquinas || maquinas.length === 0) {
    return 'En este momento no tengo informacion de maquinas para mostrarte.';
  }
  const lista = maquinas.map((m) => `• ${m.nombre} (${m.grupo_muscular})`).join('\n');
  return `Estas son algunas de nuestras maquinas:\n${lista}`;
}

function formatearProductos(productos) {
  if (!productos || productos.length === 0) {
    return 'Por ahora no tengo productos para mostrarte.';
  }
  const lista = productos.map((p) => `• ${p.nombre}: Bs ${p.precio}`).join('\n');
  return `Estos son nuestros productos disponibles:\n${lista}`;
}

// Modo test: sin llamar a Gemini. Es deliberadamente simple y
// determinístico por palabras clave en el mensaje; no intenta imitar el
// comportamiento real del modelo, solo dar resultados estables para la
// suite automatizada (NODE_ENV === 'test').
async function procesarMensajeDePrueba(mensaje, contexto) {
  const texto = (mensaje || '').toLowerCase();

  if (PALABRAS_DERIVACION.some((palabra) => texto.includes(palabra))) {
    const derivado = await ejecutarHerramienta('derivar_humano', { motivo: mensaje }, contexto);
    return {
      respuesta: 'Listo, te conecto con el personal de recepcion para que te ayude con eso. Ya aviso al equipo. 🙌',
      derivadoHumano: derivado === true,
    };
  }

  if (texto.includes('plan') || texto.includes('precio')) {
    const planes = await ejecutarHerramienta('consultar_planes', {}, contexto);
    return { respuesta: formatearPlanes(planes), derivadoHumano: false };
  }

  if (texto.includes('maquina') || texto.includes('máquina')) {
    const maquinas = await ejecutarHerramienta('consultar_maquinas', {}, contexto);
    return { respuesta: formatearMaquinas(maquinas), derivadoHumano: false };
  }

  if (texto.includes('producto')) {
    const productos = await ejecutarHerramienta('consultar_productos', {}, contexto);
    return { respuesta: formatearProductos(productos), derivadoHumano: false };
  }

  return {
    respuesta: 'Hola! Soy el asistente virtual de Arena Gym 💪 Contame en que te puedo ayudar: planes, maquinas o productos.',
    derivadoHumano: false,
  };
}

// Modo real: llama a Gemini por REST con function-calling. Sigue la misma
// division que proponerRutina.js (modo test sin red vs. modo real por
// REST), pero aqui ademas hay que resolver el loop de function-calling: si
// Gemini devuelve un functionCall, se ejecuta la herramienta, se agrega el
// turno del modelo y el functionResponse al historial, y se repite. El
// limite de 4 pasos es una decision de diseno de esta task (el brief no fija
// un numero): alcanza para encadenar como mucho un par de consultas de
// catalogo mas la derivacion, sin arriesgar un loop infinito si el modelo
// insiste en llamar herramientas. El formato exacto de los turnos de
// function-calling por REST no lo valida esta suite (requiere credenciales
// reales, ver Task 10).
const MAX_PASOS_FUNCTION_CALLING = 4;

// Reintentos ante sobrecarga del modelo (503 "high demand"), limite de
// tasa (429) o un 402 puntual de facturacion (visto una vez justo durante
// la propagacion de un cambio de tarjeta en la cuenta de Google Cloud):
// son errores transitorios del lado de Gemini, no de nuestro codigo, y
// suelen resolverse solos en unos segundos. 3 reintentos (4 intentos en
// total) con espera creciente (1s, 2s, 3s) dejan margen de sobra dentro de
// maxDuration=60s del webhook sin arriesgar que el usuario espere
// demasiado.
const REINTENTOS_GEMINI = 3;
const ESPERA_BASE_MS = 1000;
const CODIGOS_REINTENTABLES = new Set([402, 429, 503]);

// Presupuesto de tiempo total para toda la conversacion con Gemini (todos
// los pasos de function-calling y todos sus reintentos). El webhook corre
// con maxDuration=59s: sin este limite, el peor caso (4 pasos x 4 intentos
// con backoff creciente, mas latencia de red cuando Gemini esta
// degradado) supera facilmente esos 59s y Vercel mata la funcion sin que
// el cliente reciba ni siquiera el aviso de fallback. 45s deja margen
// para el resto del webhook (DB, respuesta a Telegram). Ademas, cada
// intento individual se corta a los TIMEOUT_POR_INTENTO_MS para que una
// sola llamada colgada no consuma todo el presupuesto.
const PRESUPUESTO_TOTAL_MS = 45000;
const TIMEOUT_POR_INTENTO_MS = 15000;

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function llamarGeminiConReintentos(url, body, limiteAbsoluto) {
  let ultimoError;

  for (let intento = 0; intento <= REINTENTOS_GEMINI; intento++) {
    if (Date.now() >= limiteAbsoluto) {
      throw ultimoError || new Error('Se agoto el presupuesto de tiempo esperando a Gemini');
    }

    const controlador = new AbortController();
    const timeoutId = setTimeout(() => controlador.abort(), TIMEOUT_POR_INTENTO_MS);
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controlador.signal,
      });
    } catch (e) {
      ultimoError = new Error(`Gemini no respondió a tiempo: ${e.message}`);
      const espera = ESPERA_BASE_MS * (intento + 1);
      if (intento === REINTENTOS_GEMINI || Date.now() + espera >= limiteAbsoluto) throw ultimoError;
      await esperar(espera);
      continue;
    } finally {
      clearTimeout(timeoutId);
    }

    if (res.ok) return res;

    // Se incluye el cuerpo del error (acotado) en el mensaje: el codigo
    // solo no dice por que Gemini rechazo la solicitud (ej. "Please
    // ensure that multiturn requests alternate..." o un detalle de
    // facturacion), y eso es justo lo que hace falta ver en los logs de
    // produccion para diagnosticar sin adivinar.
    const cuerpo = await res.text().catch(() => '');
    ultimoError = new Error(`Gemini respondió ${res.status}: ${cuerpo.slice(0, 500)}`);

    const reintentable = CODIGOS_REINTENTABLES.has(res.status);
    if (!reintentable || intento === REINTENTOS_GEMINI) break;

    const espera = ESPERA_BASE_MS * (intento + 1);
    if (Date.now() + espera >= limiteAbsoluto) break;
    await esperar(espera);
  }

  throw ultimoError;
}

async function llamarGemini({ idConversacion, historial, mensaje }) {
  const modelo = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const contexto = { idConversacion };

  // Gemini exige que los turnos alternen user/model: si el historial trae
  // varios mensajes seguidos del mismo rol (p. ej. el cliente escribio
  // varias veces sin que el bot respondiera, algo comun cuando quedo
  // derivado a humano), hay que fusionarlos en un solo turno o la API
  // responde 400 "multiturn requests alternate...".
  const turnosCrudos = [
    ...(historial || []).map((m) => ({
      role: m.emisor === 'CLIENTE' ? 'user' : 'model',
      texto: m.contenido,
    })),
    { role: 'user', texto: mensaje },
  ];

  const contents = [];
  for (const turno of turnosCrudos) {
    const anterior = contents[contents.length - 1];
    if (anterior && anterior.role === turno.role) {
      anterior.parts[0].text += `\n${turno.texto}`;
    } else {
      contents.push({ role: turno.role, parts: [{ text: turno.texto }] });
    }
  }

  let derivadoHumano = false;
  const limiteAbsoluto = Date.now() + PRESUPUESTO_TOTAL_MS;

  for (let paso = 0; paso < MAX_PASOS_FUNCTION_CALLING; paso++) {
    if (Date.now() >= limiteAbsoluto) break;

    const res = await llamarGeminiConReintentos(
      url,
      {
        contents,
        systemInstruction: { parts: [{ text: construirInstruccionSistema() }] },
        tools: [{ functionDeclarations: declaraciones }],
      },
      limiteAbsoluto
    );

    const data = await res.json();
    const candidato = data.candidates?.[0];
    const parts = candidato?.content?.parts || [];
    const functionCallPart = parts.find((p) => p.functionCall);

    if (!functionCallPart) {
      const texto = parts.map((p) => p.text).filter(Boolean).join('\n');
      return {
        respuesta: texto || 'Perdon, no pude procesar tu mensaje. Un momento por favor.',
        derivadoHumano,
      };
    }

    const { name, args } = functionCallPart.functionCall;
    const resultado = await ejecutarHerramienta(name, args || {}, contexto);

    if (name === 'derivar_humano' && resultado === true) {
      derivadoHumano = true;
    }

    // El campo "response" de functionResponse debe ser un objeto/struct:
    // Gemini rechaza con 400 ("Proto field is not repeating, cannot start
    // list") si se le manda un array o un valor suelto, y herramientas
    // como consultarPlanes/consultarMaquinas devuelven arrays. Se envuelve
    // siempre en un objeto para que el formato sea valido sin importar
    // que tipo devuelva cada herramienta.
    const respuestaEnvuelta =
      resultado !== null && typeof resultado === 'object' && !Array.isArray(resultado)
        ? resultado
        : { resultado };

    // Se reenvia la parte completa que mando el modelo (no solo
    // functionCall): algunos modelos adjuntan un "thoughtSignature" junto
    // al functionCall que Gemini exige recibir de vuelta sin modificar, o
    // responde 400 ("Function call is missing a thought_signature").
    // Ademas, el turno con el resultado de la funcion va con role "user"
    // (no "function": Gemini responde 400 "Role 'function' is not
    // supported. Please use a valid role: user, model").
    contents.push({ role: 'model', parts: [functionCallPart] });
    contents.push({
      role: 'user',
      parts: [{ functionResponse: { name, response: respuestaEnvuelta } }],
    });
  }

  return {
    respuesta: 'Dejame conectarte con el equipo de recepcion para resolver esto mejor.',
    derivadoHumano,
  };
}

export async function procesarMensaje({ idConversacion, historial = [], mensaje }) {
  const contexto = { idConversacion };

  if (process.env.NODE_ENV === 'test') {
    return procesarMensajeDePrueba(mensaje, contexto);
  }

  return llamarGemini({ idConversacion, historial, mensaje });
}

export default procesarMensaje;
