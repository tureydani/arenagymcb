import { describe, it, expect } from 'vitest';
import { GET as jornadasGET } from '@/app/api/jornadas-caja/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';

const ID_ADMIN = 2;
const ID_OTRO = 7;

function reqGet(url: string, token: string) {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

function reqBody(url: string, method: string, token: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function cerrar(id: number, token: string, efectivoContado: number) {
  const res = await cerrarPATCH(
    reqBody(`http://localhost/api/jornadas-caja/${id}/cerrar`, 'PATCH', token, {
      efectivo_contado: efectivoContado,
    }),
    { params: Promise.resolve({ id: String(id) }) }
  );
  return res.json();
}

describe('GET /api/jornadas-caja (historial filters)', () => {
  it('filters by estado/responsable/desde/hasta and reports diferencia_cero', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);

    const j1 = await abrirJornadaDePrueba(token, 0);
    await cerrar(j1.id_jornada, token, 0); // diferencia 0

    const j2 = await abrirJornadaDePrueba(token, 0);
    await cerrar(j2.id_jornada, token, 10); // diferencia distinta de 0

    const porEstado = await (
      await jornadasGET(reqGet('http://localhost/api/jornadas-caja?estado=CERRADA&limit=100', token))
    ).json();
    const ids = porEstado.data.map((j: { id_jornada: number }) => j.id_jornada);
    expect(ids).toContain(j1.id_jornada);
    expect(ids).toContain(j2.id_jornada);
    const fila1 = porEstado.data.find((j: { id_jornada: number }) => j.id_jornada === j1.id_jornada);
    const fila2 = porEstado.data.find((j: { id_jornada: number }) => j.id_jornada === j2.id_jornada);
    expect(fila1.diferencia_cero).toBe(true);
    expect(fila2.diferencia_cero).toBe(false);

    const porOtroResponsable = await (
      await jornadasGET(
        reqGet(`http://localhost/api/jornadas-caja?responsable=${ID_OTRO}&limit=100`, token)
      )
    ).json();
    const idsOtro = porOtroResponsable.data.map((j: { id_jornada: number }) => j.id_jornada);
    expect(idsOtro).not.toContain(j1.id_jornada);
    expect(idsOtro).not.toContain(j2.id_jornada);

    // "hoy" en hora Bolivia, no en UTC -- cerca de la medianoche UTC
    // ambas fechas difieren (La Paz es UTC-4) y el test se pondría flaky
    // con el corte ingenuo que usaba antes.
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
    const porFecha = await (
      await jornadasGET(
        reqGet(`http://localhost/api/jornadas-caja?desde=${hoy}&hasta=${hoy}&limit=100`, token)
      )
    ).json();
    const idsFecha = porFecha.data.map((j: { id_jornada: number }) => j.id_jornada);
    expect(idsFecha).toContain(j1.id_jornada);
    expect(idsFecha).toContain(j2.id_jornada);

    const porFechaPasada = await (
      await jornadasGET(
        reqGet('http://localhost/api/jornadas-caja?desde=2000-01-01&hasta=2000-01-02&limit=100', token)
      )
    );
    expect(porFechaPasada.status).toBe(200);
    const bodyPasado = await porFechaPasada.json();
    expect(bodyPasado.data).toEqual([]);
  });

  it('un desde/responsable con formato inválido devuelve 200 con data vacía, no un 500', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);

    const porFechaInvalida = await jornadasGET(
      reqGet('http://localhost/api/jornadas-caja?desde=no-es-una-fecha&limit=100', token)
    );
    expect(porFechaInvalida.status).toBe(200);
    expect((await porFechaInvalida.json()).data).toEqual([]);

    const porResponsableInvalido = await jornadasGET(
      reqGet('http://localhost/api/jornadas-caja?responsable=no-es-un-id&limit=100', token)
    );
    expect(porResponsableInvalido.status).toBe(200);
    expect((await porResponsableInvalido.json()).data).toEqual([]);
  });

  it('a row for an ABIERTA jornada reports diferencia_cero as null', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const body = await (
        await jornadasGET(reqGet('http://localhost/api/jornadas-caja?estado=ABIERTA&limit=100', token))
      ).json();
      const fila = body.data.find((j: { id_jornada: number }) => j.id_jornada === id_jornada);
      expect(fila.diferencia_cero).toBeNull();
    } finally {
      await cerrar(id_jornada, token, 0);
    }
  });
});
