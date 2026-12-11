// Una sola llamada a Gemini por solicitud (RNF-17), con el perfil ya
// anonimizado (sin nombre/apellido/CI/teléfono/email/id_cliente — el CHECK
// de propuestas_rutina lo exige de todas formas como respaldo). La
// respuesta se valida contra el catálogo real antes de guardarse.
//
// En tests (NODE_ENV==='test') no se llama a la API real: se devuelve una
// propuesta determinística construida con el propio catálogo recibido, para
// no depender de red ni de credenciales en la suite automatizada.
function respuestaDePrueba(perfilAnonimizado, catalogoMaquinasOperativas) {
  const dias = Math.min(perfilAnonimizado.dias_disponibles || 1, 7);
  const ejercicios = [];
  for (let dia = 1; dia <= dias; dia++) {
    const maquina = catalogoMaquinasOperativas[(dia - 1) % catalogoMaquinasOperativas.length];
    ejercicios.push({ id_maquina: maquina.id_maquina, dia, orden: 1, series: 3, repeticiones: 10, descanso_seg: 60, notas: null });
  }
  return { ejercicios };
}

async function llamarGemini(perfilAnonimizado, catalogoMaquinasOperativas) {
  const modelo = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  const prompt = `Eres un entrenador personal. Propón una rutina de gimnasio en JSON a partir de este perfil
(sin identificar a la persona) y este catálogo de máquinas operativas disponibles.
Perfil: ${JSON.stringify(perfilAnonimizado)}
Catálogo (usa solo estos id_maquina): ${JSON.stringify(catalogoMaquinasOperativas)}
Responde SOLO un JSON con la forma:
{"ejercicios":[{"id_maquina":number,"dia":number,"orden":number,"series":number,"repeticiones":number,"descanso_seg":number,"notas":string|null}]}
"dia" va de 1 a ${perfilAnonimizado.dias_disponibles || 1}. "series" entre 1 y 10. "repeticiones" entre 1 y 100.`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini respondió ${res.status}`);
  }

  const data = await res.json();
  const texto = data.candidates?.[0]?.content?.parts?.[0]?.text;
  return JSON.parse(texto);
}

function validar(rutinaPropuesta, perfilAnonimizado, catalogoMaquinasOperativas) {
  if (!rutinaPropuesta || !Array.isArray(rutinaPropuesta.ejercicios) || rutinaPropuesta.ejercicios.length === 0) {
    return 'La IA no devolvió ejercicios';
  }

  const idsValidos = new Set(catalogoMaquinasOperativas.map((m) => m.id_maquina));
  const diasMax = perfilAnonimizado.dias_disponibles || 7;

  for (const ej of rutinaPropuesta.ejercicios) {
    if (!idsValidos.has(ej.id_maquina)) return `La máquina ${ej.id_maquina} no existe o no está operativa`;
    if (!(ej.dia >= 1 && ej.dia <= diasMax)) return `El día ${ej.dia} excede los días disponibles del cliente`;
    if (!(ej.series >= 1 && ej.series <= 10)) return 'Las series deben estar entre 1 y 10';
    if (!(ej.repeticiones >= 1 && ej.repeticiones <= 100)) return 'Las repeticiones deben estar entre 1 y 100';
  }

  return null;
}

export async function proponerRutina(perfilAnonimizado, catalogoMaquinasOperativas) {
  try {
    const rutina =
      process.env.NODE_ENV === 'test'
        ? respuestaDePrueba(perfilAnonimizado, catalogoMaquinasOperativas)
        : await llamarGemini(perfilAnonimizado, catalogoMaquinasOperativas);

    const error = validar(rutina, perfilAnonimizado, catalogoMaquinasOperativas);
    if (error) return { valido: false, error };

    return { valido: true, rutina };
  } catch (err) {
    return { valido: false, error: err.message };
  }
}
