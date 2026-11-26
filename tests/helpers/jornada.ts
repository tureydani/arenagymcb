import { GET as abiertaGET } from '@/app/api/jornadas-caja/abierta/route';
import { POST as jornadasPOST } from '@/app/api/jornadas-caja/route';

// Llama al handler de la ruta "abierta" directamente (sin HTTP), pasándole un
// Request real con el token. Hoy el handler no lo usa, pero la Task 2 le agrega
// verificarAuthPersonal(request), que necesita el request para existir.
// El cast permite pasar el argumento aunque la versión actual del GET no lo declare.
const llamarAbierta = abiertaGET as unknown as (request: Request) => Promise<Response>;

async function leerJornadaAbierta(token: string): Promise<unknown> {
  const req = new Request('http://localhost/api/jornadas-caja/abierta', {
    headers: { authorization: `Bearer ${token}` },
  });
  const res = await llamarAbierta(req);
  return res.json();
}

/**
 * Falla si ya hay una jornada abierta en la base. Nunca la cierra ni la altera:
 * podría ser un turno real, incluso dejado abierto durante pruebas manuales.
 */
export async function exigirSinJornadaAbierta(token: string): Promise<void> {
  const abierta = await leerJornadaAbierta(token);
  if (abierta) {
    throw new Error(
      'Hay una jornada abierta en esta base de datos — cerrala manualmente desde el panel antes de correr las pruebas'
    );
  }
}

/**
 * Abre una jornada de prueba vía el handler POST /api/jornadas-caja.
 * Antes verifica que no haya otra abierta, para fallar igual de claro.
 */
export async function abrirJornadaDePrueba(
  token: string,
  saldoInicial: number
): Promise<{ id_jornada: number }> {
  await exigirSinJornadaAbierta(token);

  const req = new Request('http://localhost/api/jornadas-caja', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ saldo_inicial_efectivo: saldoInicial }),
  });
  const res = await jornadasPOST(req);
  if (!res.ok) {
    throw new Error(`No se pudo abrir la jornada de prueba (HTTP ${res.status})`);
  }
  return (await res.json()) as { id_jornada: number };
}
