'use client';

import { useState } from 'react';
import SearchBar from '@/components/ui/SearchBar';
import { IconSearch } from '@/components/ui/icons';
import { tiempoRelativo } from '@/lib/tiempoRelativo';
import { filtrarConversaciones } from './filtrarConversaciones';
import type { Conteos, FilaConversacion } from './tipos';

export type Pestana = 'PENDIENTE_RECEPCION' | 'ATENDIDA_HUMANO' | 'IA_ACTIVA' | 'CERRADA' | '';

const PESTANAS: { value: Pestana; label: string }[] = [
  { value: 'PENDIENTE_RECEPCION', label: 'Pendientes' },
  { value: 'ATENDIDA_HUMANO', label: 'En atención' },
  { value: 'IA_ACTIVA', label: 'IA' },
  { value: 'CERRADA', label: 'Cerradas' },
  { value: '', label: 'Todas' },
];

const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE_RECEPCION: 'bg-[var(--warning)]',
  ATENDIDA_HUMANO: 'bg-[var(--accent)]',
  IA_ACTIVA: 'bg-[var(--text-secondary)]',
  CERRADA: 'bg-[var(--surface-border)]',
};

const ETIQUETA_EMISOR: Record<string, string> = {
  CLIENTE: 'Cliente',
  BOT: 'IA',
  PERSONAL: 'Recepción',
};

function truncar(texto: string, max = 80): string {
  return texto.length > max ? `${texto.slice(0, max)}…` : texto;
}

export default function BandejaConversaciones(props: {
  filas: FilaConversacion[];
  total: number;
  conteos: Conteos;
  pestanaActiva: Pestana;
  onCambiarPestana: (p: Pestana) => void;
  idSeleccionado: number | null;
  onSeleccionar: (fila: FilaConversacion) => void;
  cargando: boolean;
  onCargarMas: () => void;
}) {
  const { filas, total, conteos, pestanaActiva, onCambiarPestana, idSeleccionado, onSeleccionar, cargando, onCargarMas } =
    props;
  const [texto, setTexto] = useState('');
  const filasFiltradas = filtrarConversaciones(filas, texto);
  const hayMas = !cargando && filas.length < total;

  return (
    <div className="flex h-full flex-col border-r border-[var(--surface-border)] bg-[var(--surface)]">
      <div className="flex flex-wrap gap-1 border-b border-[var(--surface-border)] p-2">
        {PESTANAS.map((p) => {
          const activa = p.value === pestanaActiva;
          const conteo = p.value in conteos ? conteos[p.value as keyof Conteos] : null;
          return (
            <button
              key={p.value || 'todas'}
              onClick={() => onCambiarPestana(p.value)}
              className={`rounded-md border-l-2 px-2 py-1 text-xs font-medium ${
                activa
                  ? 'border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--background)]'
              }`}
            >
              {p.label}
              {conteo !== null && <span className="ml-1">{conteo}</span>}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 border-b border-[var(--surface-border)] p-2">
        <IconSearch />
        <SearchBar value={texto} onChange={setTexto} placeholder="Buscar conversación…" />
      </div>

      <div className="flex-1 overflow-y-auto">
        {cargando ? (
          <p className="p-4 text-sm text-[var(--text-secondary)]">Cargando…</p>
        ) : filasFiltradas.length === 0 ? (
          <p className="p-4 text-sm text-[var(--text-secondary)]">No hay conversaciones en este estado.</p>
        ) : (
          filasFiltradas.map((fila) => {
            const seleccionada = fila.id_conversacion === idSeleccionado;
            const preview = fila.ultimo_mensaje
              ? truncar(`${ETIQUETA_EMISOR[fila.ultimo_mensaje.emisor] ?? fila.ultimo_mensaje.emisor}: ${fila.ultimo_mensaje.contenido}`)
              : 'Sin mensajes todavía';

            return (
              <button
                key={fila.id_conversacion}
                onClick={() => onSeleccionar(fila)}
                className={`flex w-full flex-col gap-1 border-l-2 border-b border-[var(--surface-border)] px-3 py-2 text-left ${
                  seleccionada
                    ? 'border-l-[var(--accent)] bg-[var(--accent-bg)]'
                    : 'border-l-transparent hover:bg-[var(--background)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 truncate text-sm font-medium">
                    <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${COLOR_ESTADO[fila.estado] ?? ''}`} />
                    {fila.nombre_contacto ?? String(fila.chat_id)}
                  </span>
                  {fila.fecha_ultimo_mensaje && (
                    <span className="shrink-0 text-xs text-[var(--text-secondary)]">
                      {tiempoRelativo(fila.fecha_ultimo_mensaje)}
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-[var(--text-secondary)]">{preview}</p>
                {fila.estado === 'PENDIENTE_RECEPCION' && fila.fecha_derivacion && (
                  <p className="text-xs text-[var(--warning)]">Esperando {tiempoRelativo(fila.fecha_derivacion)}</p>
                )}
                {fila.estado === 'ATENDIDA_HUMANO' && fila.personalAtiende && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Atiende: {fila.personalAtiende.nombre} {fila.personalAtiende.apellido}
                  </p>
                )}
              </button>
            );
          })
        )}
        {hayMas && (
          <button
            onClick={onCargarMas}
            className="w-full border-b border-[var(--surface-border)] p-2 text-center text-xs font-medium text-[var(--accent)] hover:bg-[var(--background)]"
          >
            Cargar más
          </button>
        )}
      </div>
    </div>
  );
}
