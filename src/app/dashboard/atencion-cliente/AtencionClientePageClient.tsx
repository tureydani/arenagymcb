'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/utils/api';
import { useToast } from '@/components/ui/Toast';
import DataTable, { Columna } from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import Modal from '@/components/ui/Modal';
import FormField, { inputClass } from '@/components/ui/FormField';
import RowActionButton from '@/components/ui/RowActionButton';
import Button from '@/components/ui/Button';
import { IconCheck, IconEye } from '@/components/ui/icons';
import { usePersonal } from '@/app/dashboard/DashboardShell';

type PersonalAtiende = {
  id_personal: number;
  nombre: string;
  apellido: string;
};

type FilaConversacion = {
  id_conversacion: number;
  canal: string;
  chat_id: string | number;
  estado: string;
  fecha_ultimo_mensaje: string | null;
  personalAtiende: PersonalAtiende | null;
};

type FilaMensaje = {
  id_mensaje: number;
  emisor: 'CLIENTE' | 'BOT' | 'PERSONAL';
  contenido: string;
  fecha_hora: string;
  entregado: boolean;
};

const LIMIT = 20;
const REFETCH_MS = 15000;

const ESTADOS = [
  { value: 'PENDIENTE_RECEPCION', label: 'Pendientes de recepción' },
  { value: 'ATENDIDA_HUMANO', label: 'Atendidas por personal' },
  { value: 'IA_ACTIVA', label: 'Atendidas por IA' },
  { value: 'CERRADA', label: 'Cerradas' },
  { value: '', label: 'Todas' },
];

const ETIQUETA_ESTADO: Record<string, string> = {
  PENDIENTE_RECEPCION: 'Pendiente',
  ATENDIDA_HUMANO: 'Atendida (humano)',
  IA_ACTIVA: 'Atendida (IA)',
  CERRADA: 'Cerrada',
};

const ETIQUETA_EMISOR: Record<string, string> = {
  CLIENTE: 'Cliente',
  BOT: 'IA',
  PERSONAL: 'Recepción',
};

function mensajeError(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error'
  );
}

export default function AtencionClientePageClient() {
  const { mostrar } = useToast();
  const { id_personal } = usePersonal();

  const [filas, setFilas] = useState<FilaConversacion[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [estado, setEstado] = useState('PENDIENTE_RECEPCION');

  const [conversacionAbierta, setConversacionAbierta] = useState<FilaConversacion | null>(null);
  const [mensajes, setMensajes] = useState<FilaMensaje[]>([]);
  const [cargandoMensajes, setCargandoMensajes] = useState(false);
  const [textoMensaje, setTextoMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargarLista = useCallback(
    (mostrarCargando: boolean) => {
      if (mostrarCargando) setCargando(true);
      return api
        .get('/atencion-cliente', {
          params: { estado: estado || undefined, page, limit: LIMIT },
        })
        .then(({ data }) => {
          setFilas(data.data);
          setTotal(data.total);
        })
        .catch((err) => mostrar(mensajeError(err), 'error'))
        .finally(() => {
          if (mostrarCargando) setCargando(false);
        });
    },
    [estado, page, mostrar]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarLista(true);
  }, [cargarLista]);

  useEffect(() => {
    const intervalo = setInterval(() => {
      cargarLista(false);
    }, REFETCH_MS);
    return () => clearInterval(intervalo);
  }, [cargarLista]);

  function cambiarEstado(valor: string) {
    setEstado(valor);
    setPage(1);
  }

  function cargarMensajes(idConversacion: number) {
    setCargandoMensajes(true);
    api
      .get(`/atencion-cliente/${idConversacion}/mensajes`)
      .then(({ data }) => setMensajes(data.data))
      .catch((err) => mostrar(mensajeError(err), 'error'))
      .finally(() => setCargandoMensajes(false));
  }

  function abrirConversacion(fila: FilaConversacion) {
    setConversacionAbierta(fila);
    setTextoMensaje('');
    cargarMensajes(fila.id_conversacion);
  }

  function cerrarModal() {
    setConversacionAbierta(null);
    setMensajes([]);
  }

  function tomar(fila: FilaConversacion) {
    api
      .post(`/atencion-cliente/${fila.id_conversacion}/tomar`)
      .then(() => {
        mostrar('Conversación tomada', 'exito');
        cargarLista(true);
      })
      .catch((err) => {
        mostrar(mensajeError(err), 'error');
        cargarLista(true);
      });
  }

  function enviarMensaje() {
    if (!conversacionAbierta || !textoMensaje.trim()) return;
    setEnviando(true);
    api
      .post(`/atencion-cliente/${conversacionAbierta.id_conversacion}/mensajes`, {
        contenido: textoMensaje.trim(),
      })
      .then(() => {
        setTextoMensaje('');
        cargarMensajes(conversacionAbierta.id_conversacion);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'))
      .finally(() => setEnviando(false));
  }

  function devolverAIA() {
    if (!conversacionAbierta) return;
    api
      .post(`/atencion-cliente/${conversacionAbierta.id_conversacion}/devolver-ia`)
      .then(() => {
        mostrar('Conversación devuelta a la IA', 'exito');
        cerrarModal();
        cargarLista(true);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }

  function cerrarConversacion() {
    if (!conversacionAbierta) return;
    api
      .post(`/atencion-cliente/${conversacionAbierta.id_conversacion}/cerrar`)
      .then(() => {
        mostrar('Conversación cerrada', 'exito');
        cerrarModal();
        cargarLista(true);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }

  const esMia = (fila: FilaConversacion) => fila.personalAtiende?.id_personal === id_personal;

  const columnas: Columna<FilaConversacion>[] = [
    {
      key: 'fecha',
      header: 'Último mensaje',
      render: (f) => (f.fecha_ultimo_mensaje ? new Date(f.fecha_ultimo_mensaje).toLocaleString('es-BO') : '—'),
    },
    { key: 'canal', header: 'Canal', render: (f) => f.canal },
    { key: 'chat', header: 'Chat', render: (f) => String(f.chat_id) },
    { key: 'estado', header: 'Estado', render: (f) => ETIQUETA_ESTADO[f.estado] ?? f.estado },
    {
      key: 'atiende',
      header: 'Atiende',
      render: (f) => (f.personalAtiende ? `${f.personalAtiende.nombre} ${f.personalAtiende.apellido}` : '—'),
    },
  ];

  return (
    <div>
      <div>
        <h1 className="font-display text-xl font-semibold">Atención al cliente</h1>
        <p className="text-sm text-[var(--text-secondary)]">{total} conversaciones</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <FormField label="Estado">
          <select value={estado} onChange={(e) => cambiarEstado(e.target.value)} className={inputClass}>
            {ESTADOS.map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(f) => f.id_conversacion}
          cargando={cargando}
          mensajeVacio="No hay conversaciones en este estado."
          acciones={(f) =>
            f.estado === 'PENDIENTE_RECEPCION' ? (
              <RowActionButton titulo="Tomar conversación" onClick={() => tomar(f)}>
                <IconCheck />
              </RowActionButton>
            ) : f.estado === 'ATENDIDA_HUMANO' && esMia(f) ? (
              <RowActionButton titulo="Abrir chat" onClick={() => abrirConversacion(f)}>
                <IconEye />
              </RowActionButton>
            ) : null
          }
        />
        <Pagination page={page} limit={LIMIT} total={total} onPageChange={setPage} />
      </div>

      {conversacionAbierta && (
        <Modal
          titulo={`Conversación #${conversacionAbierta.id_conversacion} — ${conversacionAbierta.canal} ${conversacionAbierta.chat_id}`}
          onClose={cerrarModal}
          ancho="max-w-2xl"
        >
          <div className="flex flex-col gap-4">
            <div className="max-h-96 overflow-y-auto rounded-md border border-[var(--surface-border)] bg-[var(--background)] p-3">
              {cargandoMensajes ? (
                <p className="text-sm text-[var(--text-secondary)]">Cargando mensajes…</p>
              ) : mensajes.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">Sin mensajes todavía.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {mensajes.map((m) => (
                    <div key={m.id_mensaje} className="text-sm">
                      <span className="font-medium">{ETIQUETA_EMISOR[m.emisor] ?? m.emisor}:</span>{' '}
                      <span>{m.contenido}</span>
                      <span className="ml-2 text-xs text-[var(--text-secondary)]">
                        {new Date(m.fecha_hora).toLocaleTimeString('es-BO')}
                      </span>
                      {!m.entregado && (
                        <span className="ml-2 rounded-sm bg-red-100 px-1 text-xs text-red-700">
                          no entregado
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={textoMensaje}
                onChange={(e) => setTextoMensaje(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') enviarMensaje();
                }}
                placeholder="Escribir respuesta…"
                className={`${inputClass} flex-1`}
              />
              <Button onClick={enviarMensaje} disabled={enviando || !textoMensaje.trim()}>
                Enviar
              </Button>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--surface-border)] pt-3">
              <Button variante="secondary" onClick={devolverAIA}>
                Devolver a la IA
              </Button>
              <Button variante="secondary" onClick={cerrarConversacion}>
                Cerrar conversación
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
