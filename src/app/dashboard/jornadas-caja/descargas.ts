/**
 * Descarga un archivo protegido por JWT (los endpoints de reporte exigen
 * el header Authorization, no un token por query string) y lo entrega
 * como descarga del navegador vía un object URL.
 *
 * Usa `fetch` directo (no la instancia `api`/axios) porque necesita el
 * body como blob, no JSON — por eso valida `res.ok` a mano en vez de
 * apoyarse en el interceptor 401 de `api`: sin este chequeo, un error
 * (401/403/404/500) descargaba el JSON del error como si fuera el PDF o
 * el CSV, sin avisarle nada al usuario.
 */
export async function descargarArchivo(url: string, nombreArchivo: string) {
  const token = sessionStorage.getItem('personalToken');
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let mensaje = `No se pudo descargar el archivo (HTTP ${res.status})`;
    try {
      const cuerpo = await res.json();
      if (cuerpo?.error) mensaje = cuerpo.error;
    } catch {
      // el error no vino como JSON; se usa el mensaje genérico de arriba
    }
    throw new Error(mensaje);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = nombreArchivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
