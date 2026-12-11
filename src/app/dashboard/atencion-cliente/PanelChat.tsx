'use client';

import { useEffect, useRef } from 'react';
import Button from '@/components/ui/Button';
import { IconSend, IconReturn, IconX, IconCheck } from '@/components/ui/icons';
import type { FilaConversacion } from './tipos';

const UMBRAL_SCROLL_ABAJO_PX = 48;

export type FilaMensaje = {
  id_mensaje: number;
  emisor: 'CLIENTE' | 'BOT' | 'PERSONAL';
  contenido: string;
  fecha_hora: string;
  entregado: boolean;
};

const ETIQUETA_EMISOR: Record<string, string> = {
  CLIENTE: 'Cliente',
  BOT: 'Asistente IA',
  PERSONAL: 'Recepción',
};

const ETIQUETA_ESTADO: Record<string, string> = {
  PENDIENTE_RECEPCION: 'Pendiente',
  ATENDIDA_HUMANO: 'Atendida (humano)',
  IA_ACTIVA: 'Atendida (IA)',
  CERRADA: 'Cerrada',
};

const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE_RECEPCION: 'bg-[var(--warning)]',
  ATENDIDA_HUMANO: 'bg-[var(--accent)]',
  IA_ACTIVA: 'bg-[var(--text-secondary)]',
  CERRADA: 'bg-[var(--surface-border)]',
};

export default function PanelChat(props: {
  conversacion: FilaConversacion | null;
  mensajes: FilaMensaje[];
  cargandoMensajes: boolean;
  aviso: string | null;
  esMia: boolean;
  textoMensaje: string;
  onCambiarTexto: (v: string) => void;
  onEnviar: () => void;
  enviando: boolean;
  onTomar: () => void;
  onDevolverIA: () => void;
  onCerrar: () => void;
}) {
  const {
    conversacion,
    mensajes,
    cargandoMensajes,
    aviso,
    esMia,
    textoMensaje,
    onCambiarTexto,
    onEnviar,
    enviando,
    onTomar,
    onDevolverIA,
    onCerrar,
  } = props;

  const historialRef = useRef<HTMLDivElement | null>(null);
  const estabaAbajoRef = useRef(true);

  // Si estaba viendo el final del historial, se queda ahi cuando llegan
  // mensajes nuevos (poll); si habia scrolleado hacia arriba a leer algo
  // viejo, no se le mueve la posicion.
  useEffect(() => {
    if (estabaAbajoRef.current && historialRef.current) {
      historialRef.current.scrollTop = historialRef.current.scrollHeight;
    }
  }, [mensajes]);

  function onScrollHistorial() {
    const contenedor = historialRef.current;
    if (!contenedor) return;
    estabaAbajoRef.current =
      contenedor.scrollHeight - contenedor.scrollTop - contenedor.clientHeight < UMBRAL_SCROLL_ABAJO_PX;
  }

  if (!conversacion) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
        Selecciona una conversación para ver los mensajes.
      </div>
    );
  }

  // Responder (y las acciones de gestion) solo corresponde a quien tomo
  // la conversacion: verla desde la bandeja no habilita escribir en una
  // que es de otro, de la IA, o ya cerrada.
  const puedeResponder = esMia && conversacion.estado === 'ATENDIDA_HUMANO' && !aviso;
  const envioDeshabilitado = enviando || !puedeResponder;
  const puedeTomar = conversacion.estado === 'PENDIENTE_RECEPCION';
  const puedeGestionar = puedeResponder;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--surface-border)] p-4">
        <div className="flex items-center gap-2">
          <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${COLOR_ESTADO[conversacion.estado] ?? ''}`} />
          <h2 className="font-display text-base font-semibold">
            {conversacion.nombre_contacto ?? String(conversacion.chat_id)}
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            {ETIQUETA_ESTADO[conversacion.estado] ?? conversacion.estado}
          </span>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {conversacion.canal} · {String(conversacion.chat_id)}
        </p>
        {conversacion.personalAtiende && (
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Atiende: {conversacion.personalAtiende.nombre} {conversacion.personalAtiende.apellido}
          </p>
        )}
      </div>

      {aviso && (
        <div className="border-b border-[var(--surface-border)] bg-[var(--warning-bg)] px-4 py-2 text-sm text-[var(--warning)]">
          {aviso}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4" ref={historialRef} onScroll={onScrollHistorial}>
        {cargandoMensajes ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando mensajes…</p>
        ) : mensajes.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">Sin mensajes todavía.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {mensajes.map((m) => (
              <div key={m.id_mensaje} className={`text-sm ${m.emisor !== 'CLIENTE' ? 'text-right' : ''}`}>
                <span className="font-medium">{ETIQUETA_EMISOR[m.emisor] ?? m.emisor}:</span>{' '}
                <span>{m.contenido}</span>
                <span className="ml-2 text-xs text-[var(--text-secondary)]">
                  {new Date(m.fecha_hora).toLocaleTimeString('es-BO')}
                </span>
                {!m.entregado && (
                  <span className="ml-2 rounded-sm bg-red-100 px-1 text-xs text-red-700">no entregado</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex gap-2 border-t border-[var(--surface-border)] p-3">
        <input
          type="text"
          value={textoMensaje}
          onChange={(e) => onCambiarTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onEnviar();
          }}
          placeholder="Escribir respuesta…"
          disabled={envioDeshabilitado}
          className="flex-1 rounded-md border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-sm disabled:opacity-50"
        />
        <Button onClick={onEnviar} disabled={envioDeshabilitado || !textoMensaje.trim()}>
          <span className="flex items-center gap-1">
            <IconSend /> Enviar
          </span>
        </Button>
      </div>

      {(puedeTomar || puedeGestionar) && (
        <div className="flex justify-end gap-2 border-t border-[var(--surface-border)] p-3">
          {puedeTomar && (
            <Button onClick={onTomar}>
              <span className="flex items-center gap-1">
                <IconCheck /> Tomar conversación
              </span>
            </Button>
          )}
          {puedeGestionar && (
            <>
              <Button variante="secondary" onClick={onDevolverIA}>
                <span className="flex items-center gap-1">
                  <IconReturn /> Devolver a la IA
                </span>
              </Button>
              <Button variante="secondary" onClick={onCerrar}>
                <span className="flex items-center gap-1">
                  <IconX /> Cerrar conversación
                </span>
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
