import { describe, it, expect, afterAll } from 'vitest';
import { listarAuditoria } from '@/lib/db/listarAuditoria';
import { tokenPara } from './helpers/auth';
import { abrirJornadaDePrueba } from './helpers/jornada';
import { crearRegistroDePrueba, limpiarRegistrosDePrueba } from './helpers/registro';
import { crearProductoDePrueba, limpiarProductosDePrueba } from './helpers/producto';
import { registrarIdsVentaDePrueba, limpiarVentasDePrueba } from './helpers/venta';
import { limpiarAuditoriaDePrueba } from './helpers/auditoria';
import { POST as ventasPOST } from '@/app/api/ventas/route';
import { PATCH as anularVentaPATCH } from '@/app/api/ventas/[id]/anular/route';
import { POST as pagosPOST } from '@/app/api/pagos/route';
import { PATCH as anularPagoPATCH } from '@/app/api/pagos/[id]/anular/route';
import { PATCH as anularRegistroPATCH } from '@/app/api/registro-membresias/[id]/anular/route';
import { PATCH as cerrarPATCH } from '@/app/api/jornadas-caja/[id]/cerrar/route';
import { GET as auditoriaGET } from '@/app/api/auditoria/route';

const ID_ADMIN = 2;
const ID_RECEPCION = 3;

const idsVentaAuditoria: number[] = [];
const idsPagoAuditoria: number[] = [];
const idsRegistroAuditoria: number[] = [];

afterAll(async () => {
  await limpiarAuditoriaDePrueba('ventas', idsVentaAuditoria);
  await limpiarAuditoriaDePrueba('pagos', idsPagoAuditoria);
  await limpiarAuditoriaDePrueba('registro_membresias', idsRegistroAuditoria);
  await limpiarVentasDePrueba();
  await limpiarProductosDePrueba();
  await limpiarRegistrosDePrueba();
});

function reqBody(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function reqPatch(url: string, token: string, body: unknown) {
  return new Request(url, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function cerrarJornada(id: number, token: string) {
  await cerrarPATCH(
    new Request(`http://localhost/api/jornadas-caja/${id}/cerrar`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ efectivo_contado: 999999 }),
    }),
    { params: Promise.resolve({ id: String(id) }) }
  );
}

async function crearVentaMixta(token: string, id_jornada: number, montoA: number, montoB: number) {
  const { id_producto } = await crearProductoDePrueba({ precio: montoA + montoB, stock: 10 });
  const res = await ventasPOST(
    reqBody('http://localhost/api/ventas', token, {
      items: [{ id_producto, cantidad: 1 }],
      lineas: [
        { canal_cobro: 'EFECTIVO', monto: montoA },
        { canal_cobro: 'QR', monto: montoB },
      ],
    })
  );
  expect(res.status).toBe(201);
  const creado = await res.json();
  const ids = creado.ventas.map((v: { id_venta: number }) => v.id_venta) as number[];
  registrarIdsVentaDePrueba(ids);
  return { ids, creado };
}

async function anularVenta(id_venta: number, token: string, motivo: string) {
  const res = await anularVentaPATCH(reqPatch(`http://localhost/api/ventas/${id_venta}/anular`, token, { motivo }), {
    params: Promise.resolve({ id: String(id_venta) }),
  });
  expect(res.status).toBe(200);
}

describe('listarAuditoria', () => {
  it('agrupa una venta mixta anulada en una sola fila, con el monto sumado', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { ids } = await crearVentaMixta(token, id_jornada, 25, 15);
      await anularVenta(ids[0], token, 'test auditoria');
      idsVentaAuditoria.push(...ids);

      const { data, total } = await listarAuditoria({ entidad: 'ventas', idJornada: id_jornada });

      expect(total).toBe(1);
      expect(data).toHaveLength(1);
      expect(data[0].detalle).toHaveLength(2);
      expect(Number(data[0].monto)).toBe(40);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  }, 15000);

  it('agrupa un pago mixto anulado en una sola fila, con el monto sumado', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro } = await crearRegistroDePrueba(ID_ADMIN);
      const creado = await (
        await pagosPOST(
          reqBody('http://localhost/api/pagos', token, {
            id_registro,
            lineas: [
              { canal_cobro: 'EFECTIVO', monto: 100 },
              { canal_cobro: 'TARJETA', monto: 50 },
            ],
          })
        )
      ).json();

      const resAnular = await anularPagoPATCH(reqPatch(`http://localhost/api/pagos/${creado.pagos[0].id_pago}/anular`, token, { motivo: 'test auditoria' }), {
        params: Promise.resolve({ id: String(creado.pagos[0].id_pago) }),
      });
      expect(resAnular.status).toBe(200);
      idsPagoAuditoria.push(...creado.pagos.map((p: { id_pago: number }) => p.id_pago));

      const { data, total } = await listarAuditoria({ entidad: 'pagos', idJornada: id_jornada });

      expect(total).toBe(1);
      expect(data).toHaveLength(1);
      expect(data[0].detalle).toHaveLength(2);
      expect(Number(data[0].monto)).toBe(150);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  }, 15000);

  it('pagina por grupo lógico de auditoría, no por fila física', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const grupo1 = await crearVentaMixta(token, id_jornada, 10, 10);
      await anularVenta(grupo1.ids[0], token, 'g1');
      idsVentaAuditoria.push(...grupo1.ids);

      const grupo2 = await crearVentaMixta(token, id_jornada, 5, 5);
      await anularVenta(grupo2.ids[0], token, 'g2');
      idsVentaAuditoria.push(...grupo2.ids);

      const { id_producto } = await crearProductoDePrueba({ precio: 8, stock: 10 });
      const resSimple = await ventasPOST(
        reqBody('http://localhost/api/ventas', token, { items: [{ id_producto, cantidad: 1 }], canal_cobro: 'TARJETA' })
      );
      expect(resSimple.status).toBe(201);
      const simple = await resSimple.json();
      registrarIdsVentaDePrueba([simple.id_venta]);
      await anularVenta(simple.id_venta, token, 'simple');
      idsVentaAuditoria.push(simple.id_venta);

      const { data, total } = await listarAuditoria({ entidad: 'ventas', idJornada: id_jornada, limit: 2 });

      expect(total).toBe(3);
      expect(data).toHaveLength(2);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  }, 20000);

  it('filtra por id_jornada y excluye entidades sin jornada sin romper la consulta', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro: idRegistroPago } = await crearRegistroDePrueba(ID_ADMIN);
      const creadoPago = await (
        await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro: idRegistroPago, monto: 50, canal_cobro: 'QR' }))
      ).json();
      const resAnularPago = await anularPagoPATCH(reqPatch(`http://localhost/api/pagos/${creadoPago.id_pago}/anular`, token, { motivo: 'test' }), {
        params: Promise.resolve({ id: String(creadoPago.id_pago) }),
      });
      expect(resAnularPago.status).toBe(200);
      idsPagoAuditoria.push(creadoPago.id_pago);

      const { id_registro: idRegistroInscripcion } = await crearRegistroDePrueba(ID_ADMIN);
      const resAnularRegistro = await anularRegistroPATCH(
        reqPatch(`http://localhost/api/registro-membresias/${idRegistroInscripcion}/anular`, token, { motivo: 'test' }),
        { params: Promise.resolve({ id: String(idRegistroInscripcion) }) }
      );
      expect(resAnularRegistro.status).toBe(200);
      idsRegistroAuditoria.push(idRegistroInscripcion);

      const { data, total } = await listarAuditoria({ idJornada: id_jornada });

      expect(total).toBe(1);
      expect(data[0].entidad).toBe('pagos');
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });

  it('un filtro inválido (fecha mal formada, usuario/jornada no numérico, entidad desconocida) no rompe la consulta', async () => {
    const porFecha = await listarAuditoria({ desde: 'no-es-fecha' });
    expect(porFecha).toEqual({ data: [], total: 0, page: 1, limit: 20 });

    const porPersonal = await listarAuditoria({ idPersonal: 'abc' });
    expect(porPersonal).toEqual({ data: [], total: 0, page: 1, limit: 20 });

    const porJornada = await listarAuditoria({ idJornada: 'abc' });
    expect(porJornada).toEqual({ data: [], total: 0, page: 1, limit: 20 });

    const porEntidad = await listarAuditoria({ entidad: 'no_existe' });
    expect(porEntidad).toEqual({ data: [], total: 0, page: 1, limit: 20 });
  });

  it('idPersonal filtra solo las anulaciones de ese personal', async () => {
    const token = await tokenPara(['ADMIN'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(token, 0);
    try {
      const { id_registro: idRegistroAdmin } = await crearRegistroDePrueba(ID_ADMIN);
      const creadoAdmin = await (
        await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro: idRegistroAdmin, monto: 30, canal_cobro: 'QR' }))
      ).json();
      const resAdmin = await anularPagoPATCH(reqPatch(`http://localhost/api/pagos/${creadoAdmin.id_pago}/anular`, token, { motivo: 'admin' }), {
        params: Promise.resolve({ id: String(creadoAdmin.id_pago) }),
      });
      expect(resAdmin.status).toBe(200);
      idsPagoAuditoria.push(creadoAdmin.id_pago);

      const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
      const { id_registro: idRegistroRecepcion } = await crearRegistroDePrueba(ID_ADMIN);
      const creadoRecepcion = await (
        await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro: idRegistroRecepcion, monto: 20, canal_cobro: 'EFECTIVO' }))
      ).json();
      const resRecepcion = await anularPagoPATCH(
        reqPatch(`http://localhost/api/pagos/${creadoRecepcion.id_pago}/anular`, tokenRecepcion, { motivo: 'recepcion' }),
        { params: Promise.resolve({ id: String(creadoRecepcion.id_pago) }) }
      );
      expect(resRecepcion.status).toBe(200);
      idsPagoAuditoria.push(creadoRecepcion.id_pago);

      const { data, total } = await listarAuditoria({ entidad: 'pagos', idJornada: id_jornada, idPersonal: ID_RECEPCION });

      expect(total).toBe(1);
      expect(data[0].id_personal).toBe(ID_RECEPCION);
    } finally {
      await cerrarJornada(id_jornada, token);
    }
  });
});

async function anularPagoComo(token: string, idRegistro: number, monto: number, motivo: string) {
  const creado = await (
    await pagosPOST(reqBody('http://localhost/api/pagos', token, { id_registro: idRegistro, monto, canal_cobro: 'EFECTIVO' }))
  ).json();
  const res = await anularPagoPATCH(reqPatch(`http://localhost/api/pagos/${creado.id_pago}/anular`, token, { motivo }), {
    params: Promise.resolve({ id: String(creado.id_pago) }),
  });
  expect(res.status).toBe(200);
  idsPagoAuditoria.push(creado.id_pago);
  return creado.id_pago;
}

describe('GET /api/auditoria', () => {
  it('403 para ENTRENADOR', async () => {
    const token = await tokenPara(['ENTRENADOR']);
    const res = await auditoriaGET(
      new Request('http://localhost/api/auditoria', { headers: { authorization: `Bearer ${token}` } })
    );
    expect(res.status).toBe(403);
  });

  it('ADMIN puede filtrar por usuario; RECEPCION no puede anular ese filtro y solo ve sus propias filas', async () => {
    const tokenAdmin = await tokenPara(['ADMIN'], ID_ADMIN);
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const { id_jornada } = await abrirJornadaDePrueba(tokenAdmin, 0);
    try {
      const { id_registro: idRegistroAdmin } = await crearRegistroDePrueba(ID_ADMIN);
      await anularPagoComo(tokenAdmin, idRegistroAdmin, 11, 'admin');

      const { id_registro: idRegistroRecepcion } = await crearRegistroDePrueba(ID_ADMIN);
      await anularPagoComo(tokenRecepcion, idRegistroRecepcion, 22, 'recepcion');

      // RECEPCION intenta ver las anulaciones de ADMIN via ?usuario=; debe
      // ser ignorado y solo ver las suyas propias.
      const resRecepcion = await auditoriaGET(
        new Request(`http://localhost/api/auditoria?id_jornada=${id_jornada}&usuario=${ID_ADMIN}`, {
          headers: { authorization: `Bearer ${tokenRecepcion}` },
        })
      );
      expect(resRecepcion.status).toBe(200);
      const bodyRecepcion = await resRecepcion.json();
      expect(bodyRecepcion.data.length).toBeGreaterThan(0);
      for (const fila of bodyRecepcion.data) {
        expect(fila.id_personal).toBe(ID_RECEPCION);
      }

      // ADMIN sí puede filtrar por usuario y obtiene solo las de RECEPCION.
      const resAdmin = await auditoriaGET(
        new Request(`http://localhost/api/auditoria?id_jornada=${id_jornada}&usuario=${ID_RECEPCION}`, {
          headers: { authorization: `Bearer ${tokenAdmin}` },
        })
      );
      expect(resAdmin.status).toBe(200);
      const bodyAdmin = await resAdmin.json();
      expect(bodyAdmin.data.length).toBeGreaterThan(0);
      for (const fila of bodyAdmin.data) {
        expect(fila.id_personal).toBe(ID_RECEPCION);
      }
    } finally {
      await cerrarJornada(id_jornada, tokenAdmin);
    }
  });

  it('200 para un token con roles ["ADMIN","RECEPCION"]: vista ADMIN completa', async () => {
    const tokenAdmin = await tokenPara(['ADMIN'], ID_ADMIN);
    const tokenRecepcion = await tokenPara(['RECEPCION'], ID_RECEPCION);
    const tokenAmbos = await tokenPara(['ADMIN', 'RECEPCION'], ID_ADMIN);
    const { id_jornada } = await abrirJornadaDePrueba(tokenAdmin, 0);
    try {
      const { id_registro: idRegistroRecepcion } = await crearRegistroDePrueba(ID_ADMIN);
      await anularPagoComo(tokenRecepcion, idRegistroRecepcion, 33, 'recepcion-ambos');

      // Sin filtro: la fila de RECEPCION aparece (vista completa, no 403).
      const resSinFiltro = await auditoriaGET(
        new Request(`http://localhost/api/auditoria?id_jornada=${id_jornada}`, {
          headers: { authorization: `Bearer ${tokenAmbos}` },
        })
      );
      expect(resSinFiltro.status).toBe(200);
      const bodySinFiltro = await resSinFiltro.json();
      expect(bodySinFiltro.data.some((f: { id_personal: number }) => f.id_personal === ID_RECEPCION)).toBe(true);

      // La prueba real: filtrar por ?usuario=<id distinto al propio> SÍ
      // filtra. Si el código tratara este token como RECEPCION-forzado (sin
      // mirar roles), ?usuario= se ignoraría y la fila de RECEPCION seguiría
      // apareciendo igual (porque el propio id del token es ID_ADMIN, no
      // ID_RECEPCION) -- así que filtramos por ID_ADMIN y esperamos que la
      // fila de RECEPCION NO aparezca.
      const resFiltrado = await auditoriaGET(
        new Request(`http://localhost/api/auditoria?id_jornada=${id_jornada}&usuario=${ID_ADMIN}`, {
          headers: { authorization: `Bearer ${tokenAmbos}` },
        })
      );
      expect(resFiltrado.status).toBe(200);
      const bodyFiltrado = await resFiltrado.json();
      expect(bodyFiltrado.data.some((f: { id_personal: number }) => f.id_personal === ID_RECEPCION)).toBe(false);
    } finally {
      await cerrarJornada(id_jornada, tokenAdmin);
    }
  });
});
