'use client';

import { useEffect, useState } from 'react';
import api from '@/utils/api';
import { useToast } from '@/components/ui/Toast';
import DataTable, { Columna } from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import Modal from '@/components/ui/Modal';
import FormField, { inputClass } from '@/components/ui/FormField';
import RowActionButton from '@/components/ui/RowActionButton';
import { IconEye } from '@/components/ui/icons';
import { usePersonal } from '@/app/dashboard/DashboardShell';
import { ENTIDADES_AUDITORIA } from '@/lib/auditoriaEntidades';

type DetalleAuditoria = {
  id_auditoria: number;
  id_entidad: number;
  datos_anteriores: unknown;
  datos_nuevos: unknown;
};

type FilaAuditoria = {
  id_auditoria: number;
  entidad: string;
  id_personal: number;
  personal_nombre: string;
  motivo: string | null;
  fecha_hora: string;
  monto: string | null;
  id_jornada: number | null;
  detalle: DetalleAuditoria[];
};

type OpcionPersonal = { id: number; nombre: string };
type OpcionJornada = { id: number };

const LIMIT = 20;
// Mismas entidades que `id_jornada` nunca aplica del lado del servidor
// (inscripciones y asistencias no se asocian a una jornada de caja).
const ENTIDADES_SIN_JORNADA = ['registro_membresias', 'asistencias'];

function mensajeError(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error'
  );
}

export default function AuditoriaPageClient() {
  const { mostrar } = useToast();
  const { roles } = usePersonal();
  const esAdmin = roles.includes('ADMIN');

  const [filas, setFilas] = useState<FilaAuditoria[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [cargando, setCargando] = useState(true);

  const [usuario, setUsuario] = useState('');
  const [entidad, setEntidad] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [idJornada, setIdJornada] = useState('');

  const [personal, setPersonal] = useState<OpcionPersonal[]>([]);
  const [jornadas, setJornadas] = useState<OpcionJornada[]>([]);
  const [viendoDetalle, setViendoDetalle] = useState<FilaAuditoria | null>(null);

  const jornadaDeshabilitada = ENTIDADES_SIN_JORNADA.includes(entidad);

  useEffect(() => {
    if (!esAdmin) return;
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
    api
      .get('/jornadas-caja', { params: { limit: 100 } })
      .then(({ data }) =>
        setJornadas(data.data.map((j: { id_jornada: number }) => ({ id: j.id_jornada })))
      )
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }, [esAdmin, mostrar]);

  useEffect(() => {
    let activo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true);
    api
      .get('/auditoria', {
        params: {
          page,
          limit: LIMIT,
          usuario: esAdmin && usuario ? usuario : undefined,
          entidad: entidad || undefined,
          desde: desde || undefined,
          hasta: hasta || undefined,
          id_jornada: esAdmin && !jornadaDeshabilitada && idJornada ? idJornada : undefined,
        },
      })
      .then(({ data }) => {
        if (!activo) return;
        setFilas(data.data);
        setTotal(data.total);
      })
      .catch((err) => {
        if (activo) mostrar(mensajeError(err), 'error');
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [page, usuario, entidad, desde, hasta, idJornada, esAdmin, jornadaDeshabilitada, mostrar]);

  function cambiarEntidad(valor: string) {
    setEntidad(valor);
    if (ENTIDADES_SIN_JORNADA.includes(valor)) {
      setIdJornada('');
    }
    setPage(1);
  }

  const columnas: Columna<FilaAuditoria>[] = [
    { key: 'fecha', header: 'Fecha', render: (f) => new Date(f.fecha_hora).toLocaleString('es-BO') },
    {
      key: 'tipo',
      header: 'Tipo',
      render: (f) =>
        `${ENTIDADES_AUDITORIA[f.entidad as keyof typeof ENTIDADES_AUDITORIA] ?? f.entidad}${
          f.detalle.length > 1 ? ` (${f.detalle.length} líneas)` : ''
        }`,
    },
    { key: 'motivo', header: 'Motivo', render: (f) => f.motivo ?? '—' },
    ...(esAdmin
      ? [{ key: 'quien', header: 'Quién anuló', render: (f: FilaAuditoria) => f.personal_nombre }]
      : []),
    {
      key: 'monto',
      header: 'Monto',
      align: 'right',
      render: (f) => (f.monto == null ? '—' : Number(f.monto).toFixed(2)),
    },
    { key: 'jornada', header: 'Jornada', render: (f) => f.id_jornada ?? '—' },
  ];

  return (
    <div>
      <div>
        <h1 className="font-display text-xl font-semibold">{esAdmin ? 'Auditoría' : 'Tus anulaciones'}</h1>
        <p className="text-sm text-[var(--text-secondary)]">{total} anulaciones registradas</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        {esAdmin && (
          <FormField label="Usuario">
            <select
              value={usuario}
              onChange={(e) => {
                setUsuario(e.target.value);
                setPage(1);
              }}
              className={inputClass}
            >
              <option value="">Todos</option>
              {personal.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </FormField>
        )}
        <FormField label="Tipo">
          <select value={entidad} onChange={(e) => cambiarEntidad(e.target.value)} className={inputClass}>
            <option value="">Todos</option>
            {Object.entries(ENTIDADES_AUDITORIA).map(([valor, etiqueta]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Desde">
          <input
            type="date"
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value);
              setPage(1);
            }}
            className={inputClass}
          />
        </FormField>
        <FormField label="Hasta">
          <input
            type="date"
            value={hasta}
            onChange={(e) => {
              setHasta(e.target.value);
              setPage(1);
            }}
            className={inputClass}
          />
        </FormField>
        {esAdmin && (
          <FormField label="Jornada">
            <select
              value={idJornada}
              disabled={jornadaDeshabilitada}
              onChange={(e) => {
                setIdJornada(e.target.value);
                setPage(1);
              }}
              className={`${inputClass} disabled:opacity-50`}
            >
              <option value="">Todas</option>
              {jornadas.map((j) => (
                <option key={j.id} value={j.id}>
                  #{j.id}
                </option>
              ))}
            </select>
          </FormField>
        )}
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(f) => f.id_auditoria}
          cargando={cargando}
          mensajeVacio="No hay anulaciones registradas."
          acciones={(f) => (
            <RowActionButton titulo="Ver detalle" onClick={() => setViendoDetalle(f)}>
              <IconEye />
            </RowActionButton>
          )}
        />
        <Pagination page={page} limit={LIMIT} total={total} onPageChange={setPage} />
      </div>

      {viendoDetalle && (
        <Modal titulo="Detalle de auditoría" onClose={() => setViendoDetalle(null)} ancho="max-w-2xl">
          <div className="flex flex-col gap-4">
            {viendoDetalle.detalle.map((d) => (
              <div key={d.id_auditoria}>
                <p className="text-sm font-medium">ID {d.id_entidad}</p>
                <pre className="mt-1 overflow-x-auto rounded-md bg-[var(--background)] p-3 text-xs">
                  {JSON.stringify({ antes: d.datos_anteriores, despues: d.datos_nuevos }, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
