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

function escaparCampoTab(valor) {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor);
  const necesitaComillas = /[\t"\n\r]/.test(texto);
  if (!necesitaComillas) return texto;
  return `"${texto.replace(/"/g, '""')}"`;
}

function filaCsvTab(valores) {
  return valores.map(escaparCampoTab).join('\t');
}

/**
 * Misma estructura por secciones que `construirCsvSecciones`, pero en
 * UTF-16LE con BOM y separador tabulador: Excel detecta esa combinación por
 * BOM, sin necesitar el hint `sep=;` (que aquí ya no aplica, al no separar
 * por `;`), y así las tildes no se rompen al abrir el archivo con doble
 * clic. Devuelve un Buffer (no string) porque el BOM y la codificación de
 * 2 bytes por carácter se fijan a nivel de bytes.
 */
export function construirCsvSeccionesUtf16(secciones) {
  const bloques = secciones.map((filas) => filas.map(filaCsvTab).join('\r\n'));
  const texto = bloques.join('\r\n\r\n');
  return Buffer.from('\uFEFF' + texto, 'utf16le');
}
