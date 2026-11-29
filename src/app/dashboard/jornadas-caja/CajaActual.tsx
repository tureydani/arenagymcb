'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/utils/api';
import { useToast } from '@/components/ui/Toast';
import DataTable, { Columna } from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FormField, { inputClass } from '@/components/ui/FormField';
import RowActionButton from '@/components/ui/RowActionButton';
import { IconBan } from '@/components/ui/icons';
import { CATEGORIAS_CAJA } from '@/lib/categoriasCaja';
import { CANALES_COBRO } from '@/lib/canalesCobro';
import Tarjeta from './Tarjeta';
import { descargarArchivo } from './descargas';
import PanelCierre from './PanelCierre';

type Resumen = {
  saldo_inicial_efectivo: string;
  ingresos_efectivo: string;
  ingresos_qr: string;
  ingresos_transferencia: string;
  ingresos_tarjeta: string;
  otros_ingresos_efectivo: string;
  egresos_efectivo: string;
  efectivo_esperado: string;
};

type Jornada = {
  id_jornada: number;
  estado: string;
  fecha_apertura: string;
  saldo_inicial_efectivo: string;
};

type FilaMovimiento = {
  id: number;
  origen: 'MOVIMIENTO' | 'PAGO' | 'VENTA';
  tipo: 'INGRESO' | 'EGRESO';
  categoria: string;
  concepto: string;
  canal_cobro: string | null;
  monto: string;
  fecha_hora: string;
  responsable: string;
  // Solo las filas PAGO de un pago mixto, o VENTA de una venta mixta, traen
  // su respectivo id_grupo_* (ver pagos.id_grupo_pago / ventas.id_grupo_venta);
  // anularlas anula TODAS las líneas del grupo, no solo esta fila.
  id_grupo_pago: string | null;
  id_grupo_venta: string | null;
  anulable: boolean;
};

type Personal = { roles: string[] };

const LIMIT = 20;

function rutaAnular(origen: string, id: number): string {
  if (origen === 'PAGO') return `/pagos/${id}/anular`;
  if (origen === 'VENTA') return `/ventas/${id}/anular`;
  return `/movimientos-caja/${id}/anular`;
}

export default function CajaActual() {
  const { mostrar } = useToast();

  const [personal, setPersonal] = useState<Personal | null>(null);
  const [jornada, setJornada] = useState<Jornada | null>(null);
  const [cargandoJornada, setCargandoJornada] = useState(true);
  const [resumen, setResumen] = useState<Resumen | null>(null);

  const [movimientos, setMovimientos] = useState<FilaMovimiento[]>([]);
  const [totalMovs, setTotalMovs] = useState(0);
  const [page, setPage] = useState(1);
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroCanal, setFiltroCanal] = useState('');
  const [cargandoMovs, setCargandoMovs] = useState(false);

  const [modalAbrir, setModalAbrir] = useState(false);
  const [modalMovimiento, setModalMovimiento] = useState<'INGRESO' | 'EGRESO' | null>(null);
  const [modalCerrar, setModalCerrar] = useState(false);
  const [efectivoContado, setEfectivoContado] = useState('');
  const [anulando, setAnulando] = useState<FilaMovimiento | null>(null);
  const [jornadaCerradaId, setJornadaCerradaId] = useState<number | null>(null);

  useEffect(() => {
    const guardado = sessionStorage.getItem('personal');
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (guardado) setPersonal(JSON.parse(guardado));
  }, []);

  const cargarJornada = useCallback(async () => {
    setCargandoJornada(true);
    try {
      const { data } = await api.get('/jornadas-caja/abierta');
      setJornada(data);
    } finally {
      setCargandoJornada(false);
    }
  }, []);

  const cargarResumen = useCallback(async (idJornada: number) => {
    const { data } = await api.get(`/jornadas-caja/${idJornada}/resumen`);
    setResumen(data);
  }, []);

  const cargarMovimientos = useCallback(
    async (idJornada: number, pagina: number) => {
      setCargandoMovs(true);
      try {
        const { data } = await api.get(`/jornadas-caja/${idJornada}/movimientos`, {
          params: {
            page: pagina,
            limit: LIMIT,
            tipo: filtroTipo || undefined,
            canal: filtroCanal || undefined,
          },
        });
        setMovimientos(data.data);
        setTotalMovs(data.total);
      } finally {
        setCargandoMovs(false);
      }
    },
    [filtroTipo, filtroCanal]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarJornada();
  }, [cargarJornada]);

  useEffect(() => {
    if (jornada) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      cargarResumen(jornada.id_jornada);
      cargarMovimientos(jornada.id_jornada, page);
    } else {
      setMovimientos([]);
      setTotalMovs(0);
      setResumen(null);
    }
  }, [jornada, page, cargarMovimientos, cargarResumen]);

  async function abrirJornada(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await api.post('/jornadas-caja', {
        saldo_inicial_efectivo: Number(form.get('saldo_inicial_efectivo')),
        observaciones: form.get('observaciones') || undefined,
      });
      mostrar('Jornada abierta');
      setModalAbrir(false);
      setPage(1);
      await cargarJornada();
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  async function registrarMovimiento(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modalMovimiento) return;
    const form = new FormData(e.currentTarget);
    try {
      await api.post('/movimientos-caja', {
        tipo: modalMovimiento,
        categoria: form.get('categoria'),
        monto: Number(form.get('monto')),
        concepto: form.get('concepto'),
      });
      mostrar(modalMovimiento === 'INGRESO' ? 'Ingreso registrado' : 'Egreso registrado');
      setModalMovimiento(null);
      if (jornada) {
        await Promise.all([cargarResumen(jornada.id_jornada), cargarMovimientos(jornada.id_jornada, page)]);
      }
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  async function anularMovimiento(motivo?: string) {
    if (!anulando) return;
    await api.patch(rutaAnular(anulando.origen, anulando.id), { motivo });
    mostrar('Anulado');
    if (jornada) {
      await Promise.all([cargarResumen(jornada.id_jornada), cargarMovimientos(jornada.id_jornada, page)]);
    }
  }

  async function cerrarJornada(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!jornada) return;
    const form = new FormData(e.currentTarget);
    try {
      await api.patch(`/jornadas-caja/${jornada.id_jornada}/cerrar`, {
        efectivo_contado: Number(form.get('efectivo_contado')),
        observaciones: form.get('observaciones') || undefined,
      });
      mostrar('Jornada cerrada');
      setModalCerrar(false);
      setEfectivoContado('');
      setJornadaCerradaId(jornada.id_jornada);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  const esAdmin = personal?.roles.includes('ADMIN') ?? false;

  const columnas: Columna<FilaMovimiento>[] = [
    { key: 'fecha_hora', header: 'Fecha', render: (m) => new Date(m.fecha_hora).toLocaleString('es-BO') },
    { key: 'origen', header: 'Origen', render: (m) => m.origen },
    {
      key: 'tipo',
      header: 'Tipo',
      render: (m) => (
        <span className={m.tipo === 'INGRESO' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
          {m.tipo === 'INGRESO' ? 'Ingreso' : 'Egreso'}
        </span>
      ),
    },
    { key: 'concepto', header: 'Concepto', render: (m) => m.concepto },
    { key: 'canal', header: 'Canal', render: (m) => m.canal_cobro || '—' },
    { key: 'monto', header: 'Monto (Bs)', align: 'right', render: (m) => Number(m.monto).toFixed(2) },
    { key: 'responsable', header: 'Responsable', render: (m) => m.responsable },
  ];

  if (jornadaCerradaId !== null) {
    return (
      <div>
        <p className="text-sm text-[var(--text-secondary)]">
          Jornada #{jornadaCerradaId} cerrada. Esto es lo que quedó registrado:
        </p>
        <div className="mt-4">
          <PanelCierre idJornada={jornadaCerradaId} />
        </div>
        <div className="mt-4">
          <Button
            variante="secondary"
            onClick={() => {
              setJornadaCerradaId(null);
              cargarJornada();
            }}
          >
            Volver
          </Button>
        </div>
      </div>
    );
  }

  if (cargandoJornada) {
    return <p className="text-sm text-[var(--text-secondary)]">Cargando…</p>;
  }

  if (!jornada) {
    return (
      <div>
        <p className="text-sm text-[var(--text-secondary)]">No hay una jornada de caja abierta.</p>
        <Button onClick={() => setModalAbrir(true)}>Abrir jornada</Button>

        {modalAbrir && (
          <Modal titulo="Abrir jornada" onClose={() => setModalAbrir(false)}>
            <form onSubmit={abrirJornada} className="flex flex-col gap-3">
              <FormField label="Saldo inicial en efectivo (Bs)">
                <input name="saldo_inicial_efectivo" type="number" min="0" step="0.01" required className={inputClass} />
              </FormField>
              <FormField label="Observaciones (opcional)">
                <textarea name="observaciones" rows={2} className={inputClass} />
              </FormField>
              <div className="mt-2 flex justify-end gap-2">
                <Button variante="secondary" onClick={() => setModalAbrir(false)}>
                  Cancelar
                </Button>
                <Button type="submit">Abrir</Button>
              </div>
            </form>
          </Modal>
        )}
      </div>
    );
  }

  const r = resumen;
  const diferenciaEnVivo = r && efectivoContado !== '' ? Number(efectivoContado) - Number(r.efectivo_esperado) : null;

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-[var(--text-secondary)]">
            Jornada abierta desde {new Date(jornada.fecha_apertura).toLocaleString('es-BO')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variante="secondary" onClick={() => setModalMovimiento('INGRESO')}>
            + Ingreso
          </Button>
          <Button variante="secondary" onClick={() => setModalMovimiento('EGRESO')}>
            + Egreso
          </Button>
          <Button
            variante="secondary"
            onClick={() => descargarArchivo(`/api/jornadas-caja/${jornada.id_jornada}/reporte.pdf`, `jornada-${jornada.id_jornada}.pdf`).catch((err) => mostrar((err as Error).message, 'error'))}
          >
            Descargar PDF
          </Button>
          <Button
            variante="secondary"
            onClick={() => descargarArchivo(`/api/jornadas-caja/${jornada.id_jornada}/reporte.csv`, `jornada-${jornada.id_jornada}.csv`).catch((err) => mostrar((err as Error).message, 'error'))}
          >
            Descargar CSV
          </Button>
          <Button onClick={() => setModalCerrar(true)}>Cerrar jornada</Button>
        </div>
      </div>

      {r && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tarjeta titulo="Saldo inicial" valor={r.saldo_inicial_efectivo} />
          <Tarjeta titulo="Ingresos efectivo" valor={r.ingresos_efectivo} />
          <Tarjeta titulo="Ingresos QR" valor={r.ingresos_qr} />
          <Tarjeta titulo="Ingresos tarjeta/transf." valor={(Number(r.ingresos_tarjeta) + Number(r.ingresos_transferencia)).toFixed(2)} />
          <Tarjeta titulo="Otros ingresos efectivo" valor={r.otros_ingresos_efectivo} />
          <Tarjeta titulo="Egresos" valor={r.egresos_efectivo} />
          <Tarjeta titulo="Efectivo esperado" valor={r.efectivo_esperado} destacado />
        </div>
      )}

      <div className="mt-4 flex gap-3">
        <select value={filtroTipo} onChange={(e) => { setFiltroTipo(e.target.value); setPage(1); }} className={inputClass}>
          <option value="">Todos los tipos</option>
          <option value="INGRESO">Ingreso</option>
          <option value="EGRESO">Egreso</option>
        </select>
        <select value={filtroCanal} onChange={(e) => { setFiltroCanal(e.target.value); setPage(1); }} className={inputClass}>
          <option value="">Todos los canales</option>
          {CANALES_COBRO.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={movimientos}
          idKey={(m) => `${m.origen}-${m.id}`}
          cargando={cargandoMovs}
          mensajeVacio="Todavía no hay movimientos en esta jornada."
          acciones={(m) =>
            esAdmin && (
              <RowActionButton titulo="Anular" tono="danger" onClick={() => setAnulando(m)}>
                <IconBan />
              </RowActionButton>
            )
          }
        />
        <Pagination page={page} limit={LIMIT} total={totalMovs} onPageChange={setPage} />
      </div>

      {modalMovimiento && (
        <Modal
          titulo={modalMovimiento === 'INGRESO' ? 'Registrar ingreso' : 'Registrar egreso'}
          onClose={() => setModalMovimiento(null)}
        >
          <form onSubmit={registrarMovimiento} className="flex flex-col gap-3">
            <FormField label="Categoría">
              <select name="categoria" required className={inputClass}>
                <option value="">Selecciona una categoría</option>
                {CATEGORIAS_CAJA.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Monto (Bs)">
              <input name="monto" type="number" min="0.01" step="0.01" required className={inputClass} />
            </FormField>
            <FormField label="Concepto">
              <input name="concepto" required className={inputClass} />
            </FormField>
            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setModalMovimiento(null)}>
                Cancelar
              </Button>
              <Button type="submit">Registrar</Button>
            </div>
          </form>
        </Modal>
      )}

      {modalCerrar && (
        <Modal titulo="Cerrar jornada" onClose={() => { setModalCerrar(false); setEfectivoContado(''); }}>
          <form onSubmit={cerrarJornada} className="flex flex-col gap-3">
            {r && (
              <p className="text-sm text-[var(--text-secondary)]">
                Efectivo esperado según el sistema: <strong>Bs {Number(r.efectivo_esperado).toFixed(2)}</strong>
              </p>
            )}
            <FormField label="Efectivo contado (Bs)">
              <input
                name="efectivo_contado"
                type="number"
                min="0"
                step="0.01"
                required
                value={efectivoContado}
                onChange={(e) => setEfectivoContado(e.target.value)}
                className={inputClass}
              />
            </FormField>
            {diferenciaEnVivo !== null && (
              <p
                className="text-sm font-medium"
                style={{ color: diferenciaEnVivo === 0 ? 'var(--success)' : 'var(--danger)' }}
              >
                Diferencia: Bs {diferenciaEnVivo.toFixed(2)}
              </p>
            )}
            <FormField label="Observaciones (opcional)">
              <textarea name="observaciones" rows={2} className={inputClass} />
            </FormField>
            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => { setModalCerrar(false); setEfectivoContado(''); }}>
                Cancelar
              </Button>
              <Button type="submit">Cerrar jornada</Button>
            </div>
          </form>
        </Modal>
      )}

      {anulando && (
        <ConfirmDialog
          titulo="Anular"
          descripcion={
            anulando.id_grupo_pago || anulando.id_grupo_venta
              ? `Vas a anular "${anulando.concepto}" (Bs ${Number(anulando.monto).toFixed(2)}). Esta operación es mixta: se anularán también sus otras líneas en otros canales de cobro. Esta acción queda registrada en auditoría.`
              : `Vas a anular "${anulando.concepto}" (Bs ${Number(anulando.monto).toFixed(2)}). Esta acción queda registrada en auditoría.`
          }
          pedirMotivo
          onConfirm={anularMovimiento}
          onClose={() => setAnulando(null)}
        />
      )}
    </div>
  );
}

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}
