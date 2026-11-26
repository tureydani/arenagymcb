import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Carga las variables de entorno antes de que se resuelvan los imports de
// cada archivo de prueba. Prefiere .env.test.local (base de pruebas) y, si no
// existe, usa .env.local.
const raiz = fileURLToPath(new URL('..', import.meta.url));
const candidatos = ['.env.test.local', '.env.local'].map((f) => `${raiz}${f}`);
const archivo = candidatos.find((ruta) => existsSync(ruta));

if (!archivo) {
  throw new Error(
    'No se encontró .env.test.local ni .env.local en la raíz del proyecto. ' +
      'Sin variables de entorno las pruebas no pueden conectarse a la base de datos.'
  );
}

process.loadEnvFile(archivo);
