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

type Inscripcion = {
  id_registro: number;
  nombre: string;
  apellido: string;
  telefono: string;
  plan: string;
  fecha_inicio: string;
  fecha_fin: string;
  dias_restantes: number;
  limite_asistencias: number | null;
  asistencias_usadas: number;
};

type OpcionSimple = { id: number; nombre: string };
type OpcionMembresia = { id: number; nombre: string; precio: number };

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}

export default function RegistroMembresiasPage() {
  const { filas, total, page, limit, q, cargando, setPage, buscar, crear, recargar } =
    useCrudResource<Inscripcion>('registro-membresias');
  const { mostrar } = useToast();
  const { roles } = usePersonal();
  const puedeAnular = tienePermiso(roles, 'inscripciones', 'anular');

  const [modalAbierto, setModalAbierto] = useState(false);
  const [anulando, setAnulando] = useState<Inscripcion | null>(null);
  const [clientes, setClientes] = useState<OpcionSimple[]>([]);
  const [membresias, setMembresias] = useState<OpcionMembresia[]>([]);
  const [idMembresia, setIdMembresia] = useState('');
  const [monto, setMonto] = useState('');
  const [montoTocado, setMontoTocado] = useState(false);
  const [canalCobro, setCanalCobro] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [enviando, setEnviando] = useState(false);

  function abrirModal() {
    setIdMembresia('');
    setMonto('');
    setMontoTocado(false);
    setCanalCobro('');
    setObservaciones('');
    setModalAbierto(true);
  }

  useEffect(() => {
    if (!modalAbierto) return;
    api.get('/clientes', { params: { limit: 100 } }).then(({ data }) =>
      setClientes(data.data.map((c: { id_cliente: number; nombre: string; apellido: string }) => ({
        id: c.id_cliente,
        nombre: `${c.nombre} ${c.apellido}`,
      })))
    );
    api.get('/membresias', { params: { limit: 100 } }).then(({ data }) =>
      setMembresias(
        data.data.map((m: { id_membresia: number; nombre: string; precio: string }) => ({
          id: m.id_membresia,
          nombre: m.nombre,
          precio: Number(m.precio),
        }))
      )
    );
  }, [modalAbierto]);

  const membresiaSeleccionada = membresias.find((m) => m.id === Number(idMembresia));

  function seleccionarMembresia(valor: string) {
    setIdMembresia(valor);
    const plan = membresias.find((m) => m.id === Number(valor));
    if (plan && !montoTocado) {
      setMonto(plan.precio.toFixed(2));
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);

    setEnviando(true);
    try {
      await crear({
        id_cliente: Number(form.get('id_cliente')),
        id_membresia: Number(idMembresia),
        pago: {
          monto,
          canal_cobro: canalCobro,
          observaciones: observaciones || null,
        },
      });
      mostrar('Membresía y pago registrados');
      setModalAbierto(false);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    } finally {
      setEnviando(false);
    }
  }

  async function anular(motivo?: string) {
    if (!anulando) return;
    await api.patch(`/registro-membresias/${anulando.id_registro}/anular`, { motivo });
    await recargar();
    mostrar('Inscripción anulada');
  }

  const columnas: Columna<Inscripcion>[] = [
    { key: 'cliente', header: 'Cliente', render: (r) => `${r.nombre} ${r.apellido}` },
    { key: 'plan', header: 'Plan', render: (r) => r.plan },
    { key: 'fecha_fin', header: 'Vence', render: (r) => r.fecha_fin },
    {
      key: 'dias_restantes',
      header: 'Días restantes',
      align: 'center',
      render: (r) => (
        <span
          className={
            r.dias_restantes <= 3
              ? 'rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-xs font-medium text-[var(--danger)]'
              : ''
          }
        >
          {r.dias_restantes}
        </span>
      ),
    },
    {
      key: 'asistencias',
      header: 'Asistencias',
      align: 'center',
      render: (r) => `${r.asistencias_usadas}${r.limite_asistencias ? ` / ${r.limite_asistencias}` : ''}`,
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Inscripciones</h1>
          <p className="text-sm text-[var(--text-secondary)]">{total} membresías vigentes</p>
        </div>
        <Button onClick={abrirModal}>+ Registrar inscripción</Button>
      </div>

      <div className="mt-4">
        <SearchBar value={q} onChange={buscar} placeholder="Buscar por cliente o teléfono…" />
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(r) => r.id_registro}
          cargando={cargando}
          mensajeVacio="No hay membresías vigentes."
          acciones={(r) =>
            puedeAnular ? (
              <RowActionButton titulo="Anular" tono="danger" onClick={() => setAnulando(r)}>
                <IconBan />
              </RowActionButton>
            ) : null
          }
        />
        <Pagination page={page} limit={limit} total={total} onPageChange={setPage} />
      </div>

      {modalAbierto && (
        <Modal titulo="Registrar inscripción" onClose={() => setModalAbierto(false)}>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <FormField label="Cliente">
              <select name="id_cliente" required className={inputClass}>
                <option value="">Selecciona un cliente</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Plan">
              <select
                value={idMembresia}
                onChange={(e) => seleccionarMembresia(e.target.value)}
                required
                className={inputClass}
              >
                <option value="">Selecciona un plan</option>
                {membresias.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre} — Bs {m.precio.toFixed(2)}
                  </option>
                ))}
              </select>
            </FormField>
            <p className="text-xs text-[var(--text-secondary)]">
              La fecha de vencimiento se calcula automáticamente a partir del plan elegido.
            </p>

            <div className="mt-2 border-t border-[var(--surface-border)] pt-3">
              <p className="text-sm font-medium">Información del pago</p>
              {membresiaSeleccionada && (
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Precio del plan: Bs {membresiaSeleccionada.precio.toFixed(2)}
                </p>
              )}
              <div className="mt-2 grid grid-cols-2 gap-3">
                <FormField label="Monto a cobrar (Bs)">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={monto}
                    onChange={(e) => {
                      setMonto(e.target.value);
                      setMontoTocado(true);
                    }}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Canal de cobro">
                  <select
                    value={canalCobro}
                    onChange={(e) => setCanalCobro(e.target.value)}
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
              </div>
              <FormField label="Observaciones (opcional)">
                <input
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  className={inputClass}
                />
              </FormField>
            </div>

            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? 'Registrando…' : 'Registrar'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {anulando && (
        <ConfirmDialog
          titulo="Anular inscripción"
          descripcion={`Vas a anular la membresía de ${anulando.nombre} ${anulando.apellido}. Esta acción queda registrada en auditoría.`}
          pedirMotivo
          onConfirm={anular}
          onClose={() => setAnulando(null)}
        />
      )}
    </div>
  );
}
