/**
 * Descarga un archivo protegido por JWT (los endpoints de reporte exigen
 * el header Authorization, no un token por query string) y lo entrega
 * como descarga del navegador vía un object URL.
 */
export async function descargarArchivo(url: string, nombreArchivo: string) {
  const token = sessionStorage.getItem('personalToken');
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = nombreArchivo;
  a.click();
  URL.revokeObjectURL(objectUrl);
}
