'use client';

import { useEffect, useState } from 'react';
import api from '@/utils/api';
import { useCrudResource } from '@/hooks/useCrudResource';
import { useToast } from '@/components/ui/Toast';
import DataTable, { Columna } from '@/components/ui/DataTable';
import SearchBar from '@/components/ui/SearchBar';
import Pagination from '@/components/ui/Pagination';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FormField, { inputClass } from '@/components/ui/FormField';
import RowActionButton from '@/components/ui/RowActionButton';
import { IconBan } from '@/components/ui/icons';
import { CANALES_COBRO } from '@/lib/canalesCobro';
import { usePersonal } from '@/app/dashboard/DashboardShell';
import { tienePermiso } from '@/lib/auth/permisos';

type LineaPago = {
  id_pago: number;
  canal_cobro: string;
  monto: string;
  anulado: boolean;
  observaciones: string | null;
};

type PagoAgrupado = {
  grupo_key: string;
  id_grupo_pago: string | null;
  fecha_pago: string;
  monto_total: string;
  anulado: boolean;
  registro: {
    id_registro: number;
    cliente: { nombre: string; apellido: string; telefono: string };
    membresia: { nombre: string };
  };
  lineas: LineaPago[];
};

type RegistroVigente = {
  id_registro: number;
  nombre: string;
  apellido: string;
  plan: string;
  fecha_fin: string;
};

type LineaMixta = { canal_cobro: string; monto: string };

const LINEAS_MIXTAS_INICIALES: LineaMixta[] = [
  { canal_cobro: '', monto: '' },
  { canal_cobro: '', monto: '' },
];

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}

export default function PagosPage() {
  const { filas, total, page, limit, q, cargando, setPage, buscar, crear, cerrar } =
    useCrudResource<PagoAgrupado>('pagos');
  const { mostrar } = useToast();
  const { roles } = usePersonal();
  const puedeAnular = tienePermiso(roles, 'pagos', 'anular');

  const [modalAbierto, setModalAbierto] = useState(false);
  const [anulando, setAnulando] = useState<PagoAgrupado | null>(null);
  const [registros, setRegistros] = useState<RegistroVigente[]>([]);
  const [esMixto, setEsMixto] = useState(false);
  const [lineasMixtas, setLineasMixtas] = useState<LineaMixta[]>(LINEAS_MIXTAS_INICIALES);
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!modalAbierto) return;
    api.get('/registro-membresias', { params: { limit: 100 } }).then(({ data }) => setRegistros(data.data));
  }, [modalAbierto]);

  function abrirModal() {
    setEsMixto(false);
    setLineasMixtas(LINEAS_MIXTAS_INICIALES);
    setModalAbierto(true);
  }

  function actualizarLinea(indice: number, cambios: Partial<LineaMixta>) {
    setLineasMixtas((prev) => prev.map((l, i) => (i === indice ? { ...l, ...cambios } : l)));
  }

  function agregarLinea() {
    setLineasMixtas((prev) => [...prev, { canal_cobro: '', monto: '' }]);
  }

  function quitarLinea(indice: number) {
    setLineasMixtas((prev) => prev.filter((_, i) => i !== indice));
  }

  function alternarExpandido(grupoKey: string) {
    setExpandidos((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(grupoKey)) {
        siguiente.delete(grupoKey);
      } else {
        siguiente.add(grupoKey);
      }
      return siguiente;
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const id_registro = Number(form.get('id_registro'));
    const observaciones = (form.get('observaciones') as string) || null;

    if (esMixto) {
      const invalida = lineasMixtas.some((l) => !l.canal_cobro || Number(l.monto) <= 0);
      if (invalida) {
        mostrar('Cada línea necesita un canal y un monto mayor a 0', 'error');
        return;
      }
    }

    try {
      if (esMixto) {
        await crear({
          id_registro,
          lineas: lineasMixtas.map((l) => ({ canal_cobro: l.canal_cobro, monto: l.monto })),
          observaciones,
        });
      } else {
        await crear({
          id_registro,
          monto: form.get('monto') as string,
          canal_cobro: form.get('canal_cobro') as string,
          observaciones,
        });
      }
      mostrar('Pago registrado');
      setModalAbierto(false);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  async function anular(motivo?: string) {
    if (!anulando) return;
    try {
      await cerrar(anulando.lineas[0].id_pago, { motivo });
      mostrar('Pago anulado');
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  const totalMixto = lineasMixtas.reduce((acc, l) => acc + (Number(l.monto) || 0), 0);

  const columnas: Columna<PagoAgrupado>[] = [
    { key: 'fecha', header: 'Fecha', render: (p) => new Date(p.fecha_pago).toLocaleString('es-BO') },
    {
      key: 'cliente',
      header: 'Cliente',
      render: (p) => `${p.registro.cliente.nombre} ${p.registro.cliente.apellido}`,
    },
    { key: 'plan', header: 'Plan', render: (p) => p.registro.membresia.nombre },
    {
      key: 'canal',
      header: 'Canal',
      render: (p) =>
        p.lineas.length === 1 ? (
          p.lineas[0].canal_cobro
        ) : (
          <div>
            <button
              type="button"
              onClick={() => alternarExpandido(p.grupo_key)}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Mixto {expandidos.has(p.grupo_key) ? '▾' : '▸'}
            </button>
            {expandidos.has(p.grupo_key) && (
              <div className="mt-1 flex flex-col gap-0.5 text-xs text-[var(--text-secondary)]">
                {p.lineas.map((l) => (
                  <span key={l.id_pago}>
                    {l.canal_cobro}: {Number(l.monto).toFixed(2)}
                  </span>
                ))}
              </div>
            )}
          </div>
        ),
    },
    { key: 'monto', header: 'Monto (Bs)', align: 'right', render: (p) => Number(p.monto_total).toFixed(2) },
    {
      key: 'estado',
      header: 'Estado',
      align: 'center',
      render: (p) => (p.anulado ? <span className="text-[var(--danger)]">Anulado</span> : 'Vigente'),
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Pagos</h1>
          <p className="text-sm text-[var(--text-secondary)]">{total} pagos registrados</p>
        </div>
        <Button onClick={abrirModal}>+ Registrar pago</Button>
      </div>

      <div className="mt-4">
        <SearchBar value={q} onChange={buscar} placeholder="Buscar por cliente o teléfono…" />
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(p) => p.grupo_key}
          cargando={cargando}
          mensajeVacio="No hay pagos registrados."
          acciones={(p) =>
            puedeAnular && !p.anulado && (
              <RowActionButton titulo="Anular" tono="danger" onClick={() => setAnulando(p)}>
                <IconBan />
              </RowActionButton>
            )
          }
        />
        <Pagination page={page} limit={limit} total={total} onPageChange={setPage} />
      </div>

      {modalAbierto && (
        <Modal titulo="Registrar pago" onClose={() => setModalAbierto(false)}>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <FormField label="Inscripción (cliente — plan)">
              <select name="id_registro" required className={inputClass}>
                <option value="">Selecciona una inscripción</option>
                {registros.map((r) => (
                  <option key={r.id_registro} value={r.id_registro}>
                    {r.nombre} {r.apellido} — {r.plan} (vence {r.fecha_fin})
                  </option>
                ))}
              </select>
            </FormField>
            {registros.length === 0 && (
              <p className="text-xs text-[var(--text-secondary)]">
                No hay membresías vigentes. Registra una inscripción primero.
              </p>
            )}

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={esMixto} onChange={(e) => setEsMixto(e.target.checked)} />
              Pago mixto
            </label>

            {!esMixto && (
              <>
                <FormField label="Monto (Bs)">
                  <input name="monto" type="number" min="0.01" step="0.01" required className={inputClass} />
                </FormField>
                <FormField label="Canal de cobro">
                  <select name="canal_cobro" required className={inputClass}>
                    <option value="">Selecciona un canal</option>
                    {CANALES_COBRO.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </FormField>
              </>
            )}

            {esMixto && (
              <div className="flex flex-col gap-2">
                {lineasMixtas.map((linea, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <FormField label={`Canal línea ${i + 1}`}>
                      <select
                        value={linea.canal_cobro}
                        onChange={(e) => actualizarLinea(i, { canal_cobro: e.target.value })}
                        required
                        className={inputClass}
                      >
                        <option value="">Selecciona un canal</option>
                        {CANALES_COBRO.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Monto (Bs)">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={linea.monto}
                        onChange={(e) => actualizarLinea(i, { monto: e.target.value })}
                        required
                        className={inputClass}
                      />
                    </FormField>
                    {lineasMixtas.length > 2 && (
                      <RowActionButton titulo="Quitar línea" tono="danger" onClick={() => quitarLinea(i)}>
                        <span aria-hidden>✕</span>
                      </RowActionButton>
                    )}
                  </div>
                ))}
                <Button type="button" variante="secondary" onClick={agregarLinea}>
                  + Agregar línea
                </Button>
                <p className="text-sm font-medium">Total: Bs {totalMixto.toFixed(2)}</p>
              </div>
            )}

            <FormField label="Observaciones (opcional)">
              <input name="observaciones" className={inputClass} />
            </FormField>

            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Button>
              <Button type="submit">Registrar</Button>
            </div>
          </form>
        </Modal>
      )}

      {anulando && (
        <ConfirmDialog
          titulo="Anular pago"
          descripcion={
            anulando.lineas.length > 1
              ? `Vas a anular el pago mixto de Bs ${Number(anulando.monto_total).toFixed(2)} de ${anulando.registro.cliente.nombre} ${anulando.registro.cliente.apellido} (se anulan sus ${anulando.lineas.length} líneas). Esta acción queda registrada en auditoría.`
              : `Vas a anular el pago de Bs ${Number(anulando.monto_total).toFixed(2)} de ${anulando.registro.cliente.nombre} ${anulando.registro.cliente.apellido}. Esta acción queda registrada en auditoría.`
          }
          pedirMotivo
          onConfirm={anular}
          onClose={() => setAnulando(null)}
        />
      )}
    </div>
  );
}
