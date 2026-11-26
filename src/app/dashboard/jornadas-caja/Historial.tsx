'use client';

import { useEffect, useState } from 'react';
import api from '@/utils/api';
import DataTable, { Columna } from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import FormField, { inputClass } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import PanelCierre from './PanelCierre';
import { descargarArchivo } from './descargas';

type Jornada = {
  id_jornada: number;
  estado: 'ABIERTA' | 'CERRADA';
  fecha_apertura: string;
  fecha_cierre: string | null;
  diferencia_cero: boolean | null;
};

type OpcionPersonal = { id: number; nombre: string };

const LIMIT = 20;

export default function Historial() {
  const { mostrar } = useToast();
  const [jornadas, setJornadas] = useState<Jornada[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [cargando, setCargando] = useState(true);

  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [responsable, setResponsable] = useState('');
  const [estado, setEstado] = useState('');

  const [personal, setPersonal] = useState<OpcionPersonal[]>([]);
  const [verPanel, setVerPanel] = useState<Jornada | null>(null);

  useEffect(() => {
    api
      .get('/personal', { params: { limit: 100 } })
      .then(({ data }) =>
        setPersonal(
          data.data.map((p: { id_personal: number; nombre: string; apellido: string }) => ({
            id: p.id_personal,
            nombre: `${p.nombre} ${p.apellido}`,
          }))
        )
      )
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }, [mostrar]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true);
    api
      .get('/jornadas-caja', {
        params: {
          page,
          limit: LIMIT,
          desde: desde || undefined,
          hasta: hasta || undefined,
          responsable: responsable || undefined,
          estado: estado || undefined,
        },
      })
      .then(({ data }) => {
        setJornadas(data.data);
        setTotal(data.total);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'))
      .finally(() => setCargando(false));
  }, [page, desde, hasta, responsable, estado, mostrar]);

  function exportar() {
    const params = new URLSearchParams();
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);
    if (responsable) params.set('responsable', responsable);
    if (estado) params.set('estado', estado);
    descargarArchivo(`/api/jornadas-caja/export.csv?${params.toString()}`, 'historial-cajas.csv').catch((err) =>
      mostrar(mensajeError(err), 'error')
    );
  }

  const columnas: Columna<Jornada>[] = [
    {
      key: 'id',
      header: 'Jornada',
      render: (j) => (
        <button onClick={() => setVerPanel(j)} className="text-[var(--accent)] hover:underline">
          #{j.id_jornada}
        </button>
      ),
    },
    { key: 'apertura', header: 'Apertura', render: (j) => new Date(j.fecha_apertura).toLocaleString('es-BO') },
    {
      key: 'cierre',
      header: 'Cierre',
      render: (j) => (j.fecha_cierre ? new Date(j.fecha_cierre).toLocaleString('es-BO') : '—'),
    },
    { key: 'estado', header: 'Estado', align: 'center', render: (j) => j.estado },
    {
      key: 'diferencia',
      header: 'Diferencia',
      align: 'center',
      render: (j) =>
        j.diferencia_cero === null ? (
          '—'
        ) : (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              j.diferencia_cero
                ? 'bg-[var(--success-bg)] text-[var(--success)]'
                : 'bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {j.diferencia_cero ? 'OK' : '≠ 0'}
          </span>
        ),
    },
  ];

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <FormField label="Desde">
            <input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setPage(1); }} className={inputClass} />
          </FormField>
          <FormField label="Hasta">
            <input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setPage(1); }} className={inputClass} />
          </FormField>
          <FormField label="Responsable">
            <select value={responsable} onChange={(e) => { setResponsable(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">Todos</option>
              {personal.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Estado">
            <select value={estado} onChange={(e) => { setEstado(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">Todos</option>
              <option value="ABIERTA">Abierta</option>
              <option value="CERRADA">Cerrada</option>
            </select>
          </FormField>
        </div>
        <Button variante="secondary" onClick={exportar}>
          Exportar historial CSV
        </Button>
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={jornadas}
          idKey={(j) => j.id_jornada}
          cargando={cargando}
          mensajeVacio="No hay jornadas para estos filtros."
        />
        <Pagination page={page} limit={LIMIT} total={total} onPageChange={setPage} />
      </div>

      {verPanel && (
        <Modal titulo={`Jornada #${verPanel.id_jornada}`} onClose={() => setVerPanel(null)} ancho="max-w-2xl">
          <PanelCierre idJornada={verPanel.id_jornada} />
        </Modal>
      )}
    </div>
  );
}

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error
    ?? (err as Error)?.message
    ?? 'Ocurrió un error';
}
