const BOM = '﻿';
const SEP_HINT = 'sep=;';

function escaparCampo(valor) {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor);
  const necesitaComillas = /[;"\n\r]/.test(texto);
  if (!necesitaComillas) return texto;
  return `"${texto.replace(/"/g, '""')}"`;
}

function filaCsv(valores) {
  return valores.map(escaparCampo).join(';');
}

/**
 * Construye un archivo CSV completo (una sola tabla): BOM UTF-8, línea
 * `sep=;` (hint que Excel/WPS leen para fijar el separador en vez de
 * adivinarlo por el locale regional — sin ella, en una máquina configurada
 * con `,` como separador de listas el archivo se abre entero en una sola
 * columna), separador `;`, saltos de línea `\r\n`, campos con
 * `;`/`"`/salto de línea envueltos en comillas dobles (con `"` interno
 * duplicado).
 */
export function construirCsv(filas, encabezados) {
  const lineas = [SEP_HINT, filaCsv(encabezados), ...filas.map(filaCsv)];
  return BOM + lineas.join('\r\n');
}

/**
 * Construye un CSV con varias secciones (p. ej. encabezado informativo,
 * detalle de movimientos y resumen financiero), cada una ya como array de
 * filas (arrays de celdas, la primera fila de una sección suele ser su
 * encabezado). Las secciones se separan con una línea en blanco.
 */
export function construirCsvSecciones(secciones) {
  const bloques = secciones.map((filas) => filas.map(filaCsv).join('\r\n'));
  return BOM + [SEP_HINT, ...bloques].join('\r\n\r\n');
}
