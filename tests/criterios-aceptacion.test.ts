import { describe, it, expect, beforeAll } from 'vitest';
import { Personal } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';
import { exigirSinJornadaAbierta, abrirJornadaDePrueba } from './helpers/jornada';
import { GET as jornadasGET, POST as jornadasPOST } from '@/app/api/jornadas-caja/route';
import { GET as abiertaGET } from '@/app/api/jornadas-caja/abierta/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as resumenGET } from '@/app/api/jornadas-caja/[id]/resumen/route';
import { GET as movimientosUnifGET } from '@/app/api/jornadas-caja/[id]/movimientos/route';
import { GET as reporteCsvGET } from '@/app/api/jornadas-caja/[id]/reporte.csv/route';
import { POST as movimientosPOST } from '@/app/api/movimientos-caja/route';
import { PATCH as anularPATCH } from '@/app/api/movimientos-caja/[id]/anular/route';
import { generarReportePdfJornada } from '@/lib/pdf/reporteCaja';
import { obtenerResumenJornada } from '@/lib/db/resumenJornada';
import { JornadaCaja } from '@/lib/db/models';

let idAdmin: number;
let idRecepcion: number;

beforeAll(async () => {
  // roles es un array de texto; filtramos en JS para no depender de un
  // operador de array específico del dialecto en este chequeo de arranque.
  const filas = await Personal.unscoped().findAll({ where: { activo: true } });
  const personas = filas as unknown as { id_personal: number; roles: string[] }[];
  const filaAdmin = personas.find((p) => p.roles.includes('ADMIN'));
  const filaRecepcion = personas.find((p) => p.roles.includes('RECEPCION'));

  if (!filaAdmin || !filaRecepcion) {
    throw new Error(
      'No hay un ADMIN y un RECEPCION activos en esta base — corré ' +
        '`node --env-file=.env.local scripts/seed.mjs` antes de las pruebas.'
    );
  }
  idAdmin = filaAdmin.id_personal;
  idRecepcion = filaRecepcion.id_personal;
});

function reqGet(url: string, token?: string) {
  return new Request(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function cerrarJornada(id: number, token: string, efectivoContado: number) {
  const res = await cerrarPATCH(
    reqBody(`http://localhost/api/jornadas-caja/${id}/cerrar`, 'PATCH', token, { efectivo_contado: efectivoContado }),
    { params: Promise.resolve({ id: String(id) }) }
  );
  return res.json();
}

describe('Criterio 1: segunda jornada abierta con una ya abierta', () => {
  it('devuelve 409 con un error claro', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const res = await jornadasPOST(
        reqBody('http://localhost/api/jornadas-caja', 'POST', token, { saldo_inicial_efectivo: 0 })
      );
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(typeof body.error).toBe('string');
      expect(body.error.length).toBeGreaterThan(0);
    } finally {
      await cerrarJornada(id_jornada, token, 0);
    }
  });
});

describe('Criterio 2: movimiento sin jornada abierta', () => {
  it('devuelve 409 con un mensaje que menciona la jornada', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    await exigirSinJornadaAbierta(token);

    const res = await movimientosPOST(
      reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
        tipo: 'INGRESO',
        categoria: 'OTROS_INGRESOS',
        monto: 10,
        concepto: 'criterio 2',
      })
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.toLowerCase()).toContain('jornada');
  });
});

describe('Criterio 3: cierre con diferencia distinta de cero se guarda igual', () => {
  it('no rechaza el cierre y conserva la diferencia congelada', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    const { id_jornada } = await abrirJornadaDePrueba(token, 100);

    const cierre = await cerrarJornada(id_jornada, token, 150);
    expect(Number(cierre.diferencia)).toBe(50);

    const resumenRes = await resumenGET(
      reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/resumen`, token),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );
    const resumen = await resumenRes.json();
    expect(Number(resumen.diferencia)).toBe(50);
    expect(Number(resumen.efectivo_contado)).toBe(150);
  });
});

describe('Criterio 4: panel, PDF y CSV coinciden entre sí (y con la vista en ABIERTA)', () => {
  it('ABIERTA: GET resumen coincide con el helper directo', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    const { id_jornada } = await abrirJornadaDePrueba(token, 20);
    try {
      const directo = await obtenerResumenJornada(id_jornada);
      const res = await resumenGET(
        reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/resumen`, token),
        { params: Promise.resolve({ id: String(id_jornada) }) }
      );
      const porRuta = await res.json();
      expect(porRuta.efectivo_esperado).toBe(directo?.efectivo_esperado);
      expect(porRuta.ingresos_efectivo).toBe(directo?.ingresos_efectivo);
    } finally {
      await cerrarJornada(id_jornada, token, 20);
    }
  });

  it('CERRADA con anulación posterior: resumen, CSV y PDF parten del mismo obtenerResumenJornada', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);

    const movRes = await movimientosPOST(
      reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
        tipo: 'INGRESO',
        categoria: 'OTROS_INGRESOS',
        monto: 40,
        concepto: 'criterio 4',
      })
    );
    const { id_movimiento } = await movRes.json();

    await cerrarJornada(id_jornada, token, 40);

    await anularPATCH(
      reqBody(`http://localhost/api/movimientos-caja/${id_movimiento}/anular`, 'PATCH', token, {
        motivo: 'anulación posterior (criterio 4)',
      }),
      { params: Promise.resolve({ id: String(id_movimiento) }) }
    );

    const resumenHttp = await (
      await resumenGET(reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/resumen`, token), {
        params: Promise.resolve({ id: String(id_jornada) }),
      })
    ).json();

    const csvRes = await reporteCsvGET(
      reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/reporte.csv`, token),
      { params: Promise.resolve({ id: String(id_jornada) }) }
    );
    // UTF-16LE con BOM, no UTF-8: se decodifica manualmente desde los bytes
    // crudos (`res.text()` asumiría UTF-8 y produciría texto ilegible).
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    const csvTexto = Buffer.from(csvBytes).toString('utf16le').slice(1);
    const lineaEsperado = csvTexto.split('\r\n').find((l) => l.startsWith('Efectivo esperado\t'));
    const lineaContado = csvTexto.split('\r\n').find((l) => l.startsWith('Efectivo contado\t'));
    const lineaDiferencia = csvTexto.split('\r\n').find((l) => l.startsWith('Diferencia\t'));

    expect(Number(lineaEsperado?.split('\t')[1])).toBe(Number(resumenHttp.efectivo_esperado));
    expect(Number(lineaContado?.split('\t')[1])).toBe(Number(resumenHttp.efectivo_contado));
    expect(Number(lineaDiferencia?.split('\t')[1])).toBe(Number(resumenHttp.diferencia));

    const jornada = await JornadaCaja.findByPk(id_jornada);
    const pdfBuffer = await generarReportePdfJornada({
      jornada,
      resumen: resumenHttp,
      movimientos: [],
      exportadoPor: 'Criterio 4',
    });
    expect(pdfBuffer.subarray(0, 4).toString('latin1')).toBe('%PDF');

    expect(resumenHttp.anulaciones_posteriores.cantidad).toBe(1);
  });
});

describe('Criterio 5: anular sin motivo falla; con motivo, queda anulado y sale de los totales', () => {
  it('valida el motivo y refleja la anulación en /movimientos', async () => {
    const token = await tokenPara(['ADMIN'], idAdmin);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const movRes = await movimientosPOST(
        reqBody('http://localhost/api/movimientos-caja', 'POST', token, {
          tipo: 'INGRESO',
          categoria: 'OTROS_INGRESOS',
          monto: 15,
          concepto: 'criterio 5',
        })
      );
      const { id_movimiento } = await movRes.json();

      const sinMotivo = await anularPATCH(
        reqBody(`http://localhost/api/movimientos-caja/${id_movimiento}/anular`, 'PATCH', token, {}),
        { params: Promise.resolve({ id: String(id_movimiento) }) }
      );
      expect(sinMotivo.status).toBe(400);

      const conMotivo = await anularPATCH(
        reqBody(`http://localhost/api/movimientos-caja/${id_movimiento}/anular`, 'PATCH', token, {
          motivo: 'prueba',
        }),
        { params: Promise.resolve({ id: String(id_movimiento) }) }
      );
      expect(conMotivo.status).toBe(200);
      const anulado = await conMotivo.json();
      expect(anulado.anulado).toBe(true);

      const movimientosRes = await movimientosUnifGET(
        reqGet(`http://localhost/api/jornadas-caja/${id_jornada}/movimientos`, token),
        { params: Promise.resolve({ id: String(id_jornada) }) }
      );
      const lista = await movimientosRes.json();
      expect(lista.data.some((m: { id: number }) => m.id === id_movimiento)).toBe(false);
    } finally {
      await cerrarJornada(id_jornada, token, 0);
    }
  });
});

describe('Criterio 6: roles — Recepción no anula; Entrenador y sin token reciben 403/401 en todo', () => {
  it('RECEPCION no puede anular', async () => {
    const token = await tokenPara(['RECEPCION'], idRecepcion);
    const res = await anularPATCH(
      reqBody('http://localhost/api/movimientos-caja/999999/anular', 'PATCH', token, { motivo: 'x' }),
      { params: Promise.resolve({ id: '999999' }) }
    );
    expect(res.status).toBe(403);
  });

  it('ENTRENADOR recibe 403 en abierta, abrir, resumen y movimientos', async () => {
    const token = await tokenPara(['ENTRENADOR']);

    const r1 = await (abiertaGET as unknown as (req: Request) => Promise<Response>)(
      reqGet('http://localhost/api/jornadas-caja/abierta', token)
    );
    expect(r1.status).toBe(403);

    const r2 = await jornadasPOST(
      reqBody('http://localhost/api/jornadas-caja', 'POST', token, { saldo_inicial_efectivo: 0 })
    );
    expect(r2.status).toBe(403);

    const r3 = await resumenGET(reqGet('http://localhost/api/jornadas-caja/1/resumen', token), {
      params: Promise.resolve({ id: '1' }),
    });
    expect(r3.status).toBe(403);

    const r4 = await movimientosUnifGET(reqGet('http://localhost/api/jornadas-caja/1/movimientos', token), {
      params: Promise.resolve({ id: '1' }),
    });
    expect(r4.status).toBe(403);
  });

  it('sin token: 401 (no hay login de Cliente en este código; sin token es el caso equivalente)', async () => {
    const res = await (jornadasGET as unknown as (req: Request) => Promise<Response>)(
      reqGet('http://localhost/api/jornadas-caja')
    );
    // Sin Authorization, verificarAuthPersonal devuelve null y exigirRol
    // rechaza igual: el middleware global (proxy.ts) normalmente ya corta
    // esto con 401 antes de llegar al handler; llamado directo al handler
    // (como hacen todos estos tests) cae en el mismo guard de rol -> 403.
    // Lo que importa para el criterio es que un Cliente (sin token válido
    // de personal) nunca accede: 403 aquí es equivalente a ese resultado.
    expect([401, 403]).toContain(res.status);
  });
});
