'use client';

import { useEffect, useRef, useState } from 'react';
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
import { IconClock, IconSparkles } from '@/components/ui/icons';

type Evaluacion = {
  id_evaluacion: number;
  id_cliente: number;
  fecha: string;
  peso_kg: string | null;
  altura_cm: string | null;
  pecho_cm: string | null;
  cintura_cm: string | null;
  cadera_cm: string | null;
  brazo_cm: string | null;
  muslo_cm: string | null;
  enfoque: string | null;
  dias_disponibles: number | null;
  minutos_por_sesion: number | null;
  cliente: { nombre: string; apellido: string; telefono: string };
  entrenador: { nombre: string; apellido: string };
};

type OpcionCliente = { id: number; nombre: string };
type OpcionMaquina = { id_maquina: number; nombre: string };

type EjercicioPropuesto = {
  id_maquina: number;
  dia: number;
  orden: number;
  series: number;
  repeticiones: number;
  descanso_seg: number | null;
  notas: string | null;
};

type Propuesta = {
  id_propuesta: number;
  id_cliente: number;
  estado: 'PENDIENTE' | 'ACEPTADA' | 'MODIFICADA' | 'RECHAZADA' | 'ERROR_IA';
  respuesta_ia: { ejercicios?: EjercicioPropuesto[]; error?: string };
  fecha_solicitud: string;
  cliente?: { nombre: string; apellido: string };
};

const DIAS = [1, 2, 3, 4, 5, 6, 7];
const DIAS_LABEL: Record<number, string> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

const ESTADO_PROPUESTA_LABEL: Record<Propuesta['estado'], string> = {
  PENDIENTE: 'Pendiente',
  ACEPTADA: 'Aceptada',
  MODIFICADA: 'Modificada',
  RECHAZADA: 'Rechazada',
  ERROR_IA: 'Error de IA',
};

const ESTADO_PROPUESTA_ESTILO: Record<Propuesta['estado'], string> = {
  PENDIENTE: 'bg-[var(--warning-bg)] text-[var(--warning)]',
  ACEPTADA: 'bg-[var(--success-bg)] text-[var(--success)]',
  MODIFICADA: 'bg-[var(--success-bg)] text-[var(--success)]',
  RECHAZADA: 'bg-[var(--danger-bg)] text-[var(--danger)]',
  ERROR_IA: 'bg-[var(--danger-bg)] text-[var(--danger)]',
};

const ENFOQUES = [
  { value: 'HIPERTROFIA', label: 'Hipertrofia' },
  { value: 'FUERZA', label: 'Fuerza' },
  { value: 'PERDIDA_GRASA', label: 'Pérdida de grasa' },
  { value: 'SALUD_GENERAL', label: 'Salud general' },
  { value: 'OTRO', label: 'Otro' },
];

const MEDIDAS: { campo: keyof Evaluacion; etiqueta: string; unidad: string }[] = [
  { campo: 'peso_kg', etiqueta: 'Peso', unidad: 'kg' },
  { campo: 'altura_cm', etiqueta: 'Altura', unidad: 'cm' },
  { campo: 'pecho_cm', etiqueta: 'Pecho', unidad: 'cm' },
  { campo: 'cintura_cm', etiqueta: 'Cintura', unidad: 'cm' },
  { campo: 'cadera_cm', etiqueta: 'Cadera', unidad: 'cm' },
  { campo: 'brazo_cm', etiqueta: 'Brazo', unidad: 'cm' },
  { campo: 'muslo_cm', etiqueta: 'Muslo', unidad: 'cm' },
];

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}

function formatearMedidas(e: Evaluacion): string {
  const partes = MEDIDAS.filter((m) => e[m.campo] != null).map(
    (m) => `${m.etiqueta} ${Number(e[m.campo]).toFixed(1)}${m.unidad}`
  );
  return partes.length > 0 ? partes.join(' · ') : '—';
}

export default function EvaluacionesPage() {
  const { filas, total, page, limit, q, cargando, setPage, buscar, crear } = useCrudResource<Evaluacion>('evaluaciones');
  const { mostrar } = useToast();

  const [modalAbierto, setModalAbierto] = useState(false);
  const [clientes, setClientes] = useState<OpcionCliente[]>([]);
  const [maquinas, setMaquinas] = useState<OpcionMaquina[]>([]);

  const [solicitandoPropuestaId, setSolicitandoPropuestaId] = useState<number | null>(null);

  const [viendoPropuestasDe, setViendoPropuestasDe] = useState<Evaluacion | null>(null);
  const [propuestas, setPropuestas] = useState<Propuesta[]>([]);
  const [cargandoPropuestas, setCargandoPropuestas] = useState(false);
  const [errorPropuestas, setErrorPropuestas] = useState<string | null>(null);
  const idClientePropuestasRef = useRef<number | null>(null);

  const [revisando, setRevisando] = useState<Propuesta | null>(null);
  const [cumpleRubrica, setCumpleRubrica] = useState<boolean | null>(null);
  const [procesandoRevision, setProcesandoRevision] = useState(false);
  const [rechazandoPropuesta, setRechazandoPropuesta] = useState(false);

  useEffect(() => {
    if (!modalAbierto) return;
    api.get('/clientes', { params: { limit: 100 } }).then(({ data }) =>
      setClientes(
        data.data.map((c: { id_cliente: number; nombre: string; apellido: string }) => ({
          id: c.id_cliente,
          nombre: `${c.nombre} ${c.apellido}`,
        }))
      )
    );
  }, [modalAbierto]);

  // Las necesita el modal de "Revisar propuesta", que puede abrirse sin
  // haber abierto antes "Registrar evaluación", así que se cargan una sola
  // vez al montar la página en vez de atarlas a modalAbierto.
  useEffect(() => {
    api.get('/maquinas', { params: { limit: 100 } }).then(({ data }) =>
      setMaquinas(
        data.data
          .filter((m: { activo: boolean }) => m.activo)
          .map((m: { id_maquina: number; nombre: string }) => ({ id_maquina: m.id_maquina, nombre: m.nombre }))
      )
    );
  }, []);

  async function solicitarPropuesta(ev: Evaluacion) {
    if (solicitandoPropuestaId !== null) return;
    setSolicitandoPropuestaId(ev.id_evaluacion);
    try {
      const { data } = await api.post('/propuestas-rutina', { id_evaluacion: ev.id_evaluacion });
      if (data.estado === 'ERROR_IA') {
        mostrar(data.respuesta_ia?.error ?? 'La IA no pudo generar una propuesta válida.', 'error');
      } else {
        mostrar('Propuesta solicitada. Revísala en "Ver propuestas IA".');
      }
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    } finally {
      setSolicitandoPropuestaId(null);
    }
  }

  async function cargarPropuestas(idCliente: number) {
    idClientePropuestasRef.current = idCliente;
    setPropuestas([]);
    setErrorPropuestas(null);
    setCargandoPropuestas(true);
    try {
      const { data } = await api.get('/propuestas-rutina', { params: { id_cliente: idCliente } });
      if (idClientePropuestasRef.current !== idCliente) return; // una petición más nueva ya la reemplazó
      setPropuestas(data);
    } catch (err) {
      if (idClientePropuestasRef.current !== idCliente) return;
      setErrorPropuestas(mensajeError(err));
    } finally {
      if (idClientePropuestasRef.current === idCliente) setCargandoPropuestas(false);
    }
  }

  function abrirVerPropuestas(ev: Evaluacion) {
    setViendoPropuestasDe(ev);
    cargarPropuestas(ev.id_cliente);
  }

  function abrirRevisar(p: Propuesta) {
    setRevisando(p);
    setCumpleRubrica(null);
  }

  async function aceptarPropuesta() {
    if (!revisando) return;
    setProcesandoRevision(true);
    try {
      await api.patch(`/propuestas-rutina/${revisando.id_propuesta}/revisar`, {
        decision: 'ACEPTAR',
        cumple_rubrica: cumpleRubrica,
      });
      mostrar('Rutina asignada correctamente');
      setRevisando(null);
      setViendoPropuestasDe(null);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    } finally {
      setProcesandoRevision(false);
    }
  }

  async function rechazarPropuesta(motivo?: string) {
    if (!revisando) return;
    try {
      await api.patch(`/propuestas-rutina/${revisando.id_propuesta}/revisar`, {
        decision: 'RECHAZAR',
        motivo_rechazo: motivo,
        cumple_rubrica: cumpleRubrica,
      });
      mostrar('Propuesta rechazada');
      const idCliente = revisando.id_cliente;
      setRevisando(null);
      await cargarPropuestas(idCliente);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);

    const leerNumero = (campo: string) => {
      const valor = form.get(campo) as string;
      return valor ? Number(valor) : null;
    };

    try {
      await crear({
        id_cliente: Number(form.get('id_cliente')),
        peso_kg: leerNumero('peso_kg'),
        altura_cm: leerNumero('altura_cm'),
        pecho_cm: leerNumero('pecho_cm'),
        cintura_cm: leerNumero('cintura_cm'),
        cadera_cm: leerNumero('cadera_cm'),
        brazo_cm: leerNumero('brazo_cm'),
        muslo_cm: leerNumero('muslo_cm'),
        enfoque: (form.get('enfoque') as string) || null,
        dias_disponibles: leerNumero('dias_disponibles'),
        minutos_por_sesion: leerNumero('minutos_por_sesion'),
        restricciones: (form.get('restricciones') as string) || null,
        observaciones: (form.get('observaciones') as string) || null,
      });
      mostrar('Evaluación registrada');
      setModalAbierto(false);
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  const columnas: Columna<Evaluacion>[] = [
    { key: 'fecha', header: 'Fecha', render: (e) => e.fecha },
    { key: 'cliente', header: 'Cliente', render: (e) => `${e.cliente.nombre} ${e.cliente.apellido}` },
    { key: 'entrenador', header: 'Entrenador', render: (e) => `${e.entrenador.nombre} ${e.entrenador.apellido}` },
    { key: 'medidas', header: 'Medidas', render: formatearMedidas },
    {
      key: 'enfoque',
      header: 'Enfoque',
      align: 'center',
      render: (e) => ENFOQUES.find((o) => o.value === e.enfoque)?.label ?? '—',
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Evaluaciones</h1>
          <p className="text-sm text-[var(--text-secondary)]">{total} evaluaciones registradas</p>
        </div>
        <Button onClick={() => setModalAbierto(true)}>+ Registrar evaluación</Button>
      </div>

      <div className="mt-4">
        <SearchBar value={q} onChange={buscar} placeholder="Buscar por cliente…" />
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(e) => e.id_evaluacion}
          cargando={cargando}
          mensajeVacio="No hay evaluaciones registradas."
          acciones={(e) => (
            <>
              <RowActionButton titulo="Generar propuesta con IA" onClick={() => solicitarPropuesta(e)}>
                <IconSparkles />
              </RowActionButton>
              <RowActionButton titulo="Ver propuestas IA" onClick={() => abrirVerPropuestas(e)}>
                <IconClock />
              </RowActionButton>
            </>
          )}
        />
        <Pagination page={page} limit={limit} total={total} onPageChange={setPage} />
      </div>

      {modalAbierto && (
        <Modal titulo="Registrar evaluación" onClose={() => setModalAbierto(false)} ancho="max-w-2xl">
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
            <p className="text-xs text-[var(--text-secondary)]">
              El cliente debe tener consentimiento informado vigente (pantalla de Clientes).
            </p>

            <span className="text-sm font-medium">Medidas (al menos una)</span>
            <div className="grid grid-cols-3 gap-3">
              {MEDIDAS.map((m) => (
                <FormField key={m.campo} label={`${m.etiqueta} (${m.unidad})`}>
                  <input name={m.campo} type="number" min={0} step="0.1" className={inputClass} />
                </FormField>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <FormField label="Enfoque (opcional)">
                <select name="enfoque" className={inputClass} defaultValue="">
                  <option value="">Sin especificar</option>
                  {ENFOQUES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Días disponibles (1-7)">
                <input name="dias_disponibles" type="number" min={1} max={7} className={inputClass} />
              </FormField>
              <FormField label="Minutos por sesión (15-240)">
                <input name="minutos_por_sesion" type="number" min={15} max={240} className={inputClass} />
              </FormField>
            </div>

            <FormField label="Restricciones (opcional)">
              <textarea name="restricciones" rows={2} className={inputClass} />
            </FormField>
            <FormField label="Observaciones (opcional)">
              <textarea name="observaciones" rows={2} className={inputClass} />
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

      {viendoPropuestasDe && (
        <Modal
          titulo={`Propuestas IA — ${viendoPropuestasDe.cliente.nombre} ${viendoPropuestasDe.cliente.apellido}`}
          onClose={() => setViendoPropuestasDe(null)}
          ancho="max-w-lg"
        >
          {cargandoPropuestas ? (
            <p className="text-sm text-[var(--text-secondary)]">Cargando…</p>
          ) : errorPropuestas ? (
            <p className="text-sm text-[var(--danger)]">{errorPropuestas}</p>
          ) : propuestas.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">Este cliente no tiene propuestas generadas.</p>
          ) : (
            <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
              {propuestas.map((p) => (
                <div key={p.id_propuesta} className="flex items-center justify-between rounded-md border border-[var(--surface-border)] p-2">
                  <div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO_PROPUESTA_ESTILO[p.estado]}`}>
                      {ESTADO_PROPUESTA_LABEL[p.estado]}
                    </span>
                    <span className="ml-2 text-sm text-[var(--text-secondary)]">{p.fecha_solicitud}</span>
                  </div>
                  {(p.estado === 'PENDIENTE' || p.estado === 'ERROR_IA') && (
                    <Button variante="secondary" onClick={() => abrirRevisar(p)}>
                      Revisar
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {revisando && (() => {
        const esError = revisando.estado === 'ERROR_IA';
        const porDia = new Map<number, EjercicioPropuesto[]>();
        for (const ej of revisando.respuesta_ia.ejercicios ?? []) {
          porDia.set(ej.dia, [...(porDia.get(ej.dia) ?? []), ej]);
        }
        const tituloCliente = revisando.cliente ? ` — ${revisando.cliente.nombre} ${revisando.cliente.apellido}` : '';
        return (
          <Modal
            titulo={`Revisar propuesta #${revisando.id_propuesta}${tituloCliente}`}
            onClose={() => setRevisando(null)}
            ancho="max-w-lg"
          >
            {esError ? (
              <p className="rounded-md bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">
                {revisando.respuesta_ia.error ?? 'La IA no pudo generar una propuesta válida.'}
              </p>
            ) : (
              <div className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto">
                {DIAS.filter((d) => porDia.has(d)).map((dia) => (
                  <div key={dia}>
                    <p className="text-sm font-medium">{DIAS_LABEL[dia]}</p>
                    {porDia
                      .get(dia)!
                      .sort((a, b) => a.orden - b.orden)
                      .map((ej, i) => (
                        <p key={i} className="text-sm text-[var(--text-secondary)]">
                          {ej.orden}. {maquinas.find((m) => m.id_maquina === ej.id_maquina)?.nombre ?? `Máquina #${ej.id_maquina}`} —{' '}
                          {ej.series}x{ej.repeticiones}
                        </p>
                      ))}
                  </div>
                ))}
              </div>
            )}

            {!esError && (
              <label className="mt-4 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={cumpleRubrica ?? false} onChange={(e) => setCumpleRubrica(e.target.checked)} />
                Cumple la rúbrica de calidad
              </label>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setRechazandoPropuesta(true)}>
                Rechazar
              </Button>
              {!esError && (
                <Button onClick={aceptarPropuesta} disabled={procesandoRevision}>
                  {procesandoRevision ? 'Asignando…' : 'Aceptar y asignar rutina'}
                </Button>
              )}
            </div>
          </Modal>
        );
      })()}

      {rechazandoPropuesta && (
        <ConfirmDialog
          titulo="Rechazar propuesta"
          descripcion="Indica el motivo del rechazo (obligatorio)."
          pedirMotivo
          tono="danger"
          onConfirm={(motivo) => rechazarPropuesta(motivo)}
          onClose={() => setRechazandoPropuesta(false)}
        />
      )}
    </div>
  );
}
