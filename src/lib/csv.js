const BOM = '﻿';

function escaparCampo(valor) {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor);
  const necesitaComillas = /[;"\n\r]/.test(texto);
  if (!necesitaComillas) return texto;
  return `"${texto.replace(/"/g, '""')}"`;
}

/**
 * Construye un archivo CSV completo: BOM UTF-8, separador `;`, saltos de
 * línea `\r\n`, campos con `;`/`"`/salto de línea envueltos en comillas
 * dobles (con `"` interno duplicado).
 */
export function construirCsv(filas, encabezados) {
  const lineas = [encabezados.map(escaparCampo).join(';')];
  for (const fila of filas) {
    lineas.push(fila.map(escaparCampo).join(';'));
  }
  return BOM + lineas.join('\r\n');
}
