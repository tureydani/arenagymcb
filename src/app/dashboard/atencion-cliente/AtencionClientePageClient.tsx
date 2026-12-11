'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/utils/api';
import { useToast } from '@/components/ui/Toast';
import { usePersonal } from '@/app/dashboard/DashboardShell';
import BandejaConversaciones, { Pestana } from './BandejaConversaciones';
import PanelChat, { FilaMensaje } from './PanelChat';
import { reconciliarEstadoPanel } from './reconciliarEstadoPanel';
import type { Conteos, FilaConversacion } from './tipos';

const LIMIT = 20;
const REFETCH_MS = 15000;
const CONTEOS_VACIOS: Conteos = { PENDIENTE_RECEPCION: 0, ATENDIDA_HUMANO: 0, IA_ACTIVA: 0 };

function mensajeError(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error'
  );
}

export default function AtencionClientePageClient() {
  const { mostrar } = useToast();
  const { id_personal } = usePersonal();

  const [pestana, setPestana] = useState<Pestana>('PENDIENTE_RECEPCION');
  const [limite, setLimite] = useState(LIMIT);
  const [filas, setFilas] = useState<FilaConversacion[]>([]);
  const [total, setTotal] = useState(0);
  const [conteos, setConteos] = useState<Conteos>(CONTEOS_VACIOS);
  const [cargando, setCargando] = useState(true);

  const [idSeleccionado, setIdSeleccionado] = useState<number | null>(null);
  const [filaSeleccionada, setFilaSeleccionada] = useState<FilaConversacion | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<FilaMensaje[]>([]);
  const [cargandoMensajes, setCargandoMensajes] = useState(false);
  const [textoMensaje, setTextoMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);

  const ultimaPeticionLista = useRef(0);
  // Espejan idSeleccionado/filaSeleccionada para leerlos desde el poll
  // sin que una respuesta tardia de una conversacion que el usuario ya
  // abandono pise la que esta viendo ahora.
  const idSeleccionadoRef = useRef<number | null>(null);
  const filaSeleccionadaRef = useRef<FilaConversacion | null>(null);

  useEffect(() => {
    idSeleccionadoRef.current = idSeleccionado;
  }, [idSeleccionado]);
  useEffect(() => {
    filaSeleccionadaRef.current = filaSeleccionada;
  }, [filaSeleccionada]);

  const cargarLista = useCallback(
    (mostrarCargando: boolean) => {
      const idPeticion = ++ultimaPeticionLista.current;
      if (mostrarCargando) setCargando(true);
      return api
        .get('/atencion-cliente', {
          params: { estado: pestana || undefined, page: 1, limit: limite },
        })
        .then(({ data }) => {
          if (idPeticion !== ultimaPeticionLista.current) return;
          setFilas(data.data);
          setTotal(data.total);
          setConteos(data.conteos ?? CONTEOS_VACIOS);
        })
        .catch((err) => {
          if (idPeticion !== ultimaPeticionLista.current) return;
          mostrar(mensajeError(err), 'error');
        })
        .finally(() => {
          // Se limpia el spinner con la respuesta mas reciente que llega,
          // la haya pedido o no esta misma llamada: si una llamada con
          // mostrarCargando=true queda superada por un poll silencioso,
          // su `finally` (el de la llamada vieja) nunca corre, y el
          // spinner se quedaria prendido para siempre si solo esta
          // llamada pudiera apagarlo.
          if (idPeticion !== ultimaPeticionLista.current) return;
          setCargando(false);
        });
    },
    [pestana, limite, mostrar]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarLista(true);
  }, [cargarLista]);

  function cambiarPestana(valor: Pestana) {
    setPestana(valor);
    setLimite(LIMIT);
  }

  function cargarMas() {
    setLimite((actual) => Math.min(100, actual + LIMIT));
  }

  // Preservar la posicion de scroll al llegar mensajes nuevos es
  // responsabilidad de PanelChat (tiene la referencia al contenedor que
  // realmente scrollea); aqui solo se trae la data, descartando una
  // respuesta tardia si el usuario ya selecciono otra conversacion.
  const cargarMensajes = useCallback(
    (idConversacion: number, mostrarCargando: boolean) => {
      if (mostrarCargando) setCargandoMensajes(true);
      return api
        .get(`/atencion-cliente/${idConversacion}/mensajes`)
        .then(({ data }) => {
          if (idSeleccionadoRef.current !== idConversacion) return;
          setMensajes(data.data);
        })
        .catch((err) => mostrar(mensajeError(err), 'error'))
        .finally(() => {
          if (mostrarCargando) setCargandoMensajes(false);
        });
    },
    [mostrar]
  );

  // Trae el estado mas reciente de una conversacion por id y lo aplica
  // directamente (sin pasar por reconciliarEstadoPanel): se usa tras una
  // accion propia (tomar/devolver/cerrar), donde no corresponde mostrar
  // un aviso de "cambio externo" sobre algo que el usuario mismo hizo.
  function refrescarSeleccionada(idConversacion: number) {
    return api
      .get('/atencion-cliente', { params: { id: idConversacion } })
      .then(({ data }) => {
        if (idSeleccionadoRef.current !== idConversacion) return;
        setFilaSeleccionada(data.data[0] ?? null);
        setAviso(null);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }

  // Poll unico cada REFETCH_MS: refresca la lista de la pestana activa y,
  // si hay una conversacion abierta, su estado (reconciliacion) y sus
  // mensajes.
  useEffect(() => {
    const intervalo = setInterval(() => {
      cargarLista(false);

      const idAbierta = idSeleccionado;
      if (idAbierta !== null) {
        api
          .get('/atencion-cliente', { params: { id: idAbierta } })
          .then(({ data }) => {
            // El usuario pudo haber seleccionado otra conversacion, o
            // cerrado el panel, mientras esta respuesta viajaba: no
            // pisar lo que esta viendo ahora con datos de otra.
            if (idSeleccionadoRef.current !== idAbierta) return;
            const anterior = filaSeleccionadaRef.current;
            if (!anterior || anterior.id_conversacion !== idAbierta) return;

            const fresca: FilaConversacion | null = data.data[0] ?? null;
            const resultado = reconciliarEstadoPanel(anterior, fresca, id_personal);
            setFilaSeleccionada(resultado.fila);
            setAviso(resultado.aviso);
          })
          .catch((err) => mostrar(mensajeError(err), 'error'));

        cargarMensajes(idAbierta, false);
      }
    }, REFETCH_MS);
    return () => clearInterval(intervalo);
  }, [cargarLista, cargarMensajes, idSeleccionado, id_personal, mostrar]);

  function seleccionar(fila: FilaConversacion) {
    setIdSeleccionado(fila.id_conversacion);
    setFilaSeleccionada(fila);
    setAviso(null);
    setTextoMensaje('');
    cargarMensajes(fila.id_conversacion, true);
  }

  function tomar(fila: FilaConversacion) {
    api
      .post(`/atencion-cliente/${fila.id_conversacion}/tomar`)
      .then(() => {
        mostrar('Conversación tomada', 'exito');
        refrescarSeleccionada(fila.id_conversacion);
        cargarLista(true);
      })
      .catch((err) => {
        mostrar(mensajeError(err), 'error');
        cargarLista(true);
      });
  }

  function enviarMensaje() {
    if (!filaSeleccionada || !textoMensaje.trim()) return;
    setEnviando(true);
    api
      .post(`/atencion-cliente/${filaSeleccionada.id_conversacion}/mensajes`, {
        contenido: textoMensaje.trim(),
      })
      .then(() => {
        setTextoMensaje('');
        cargarMensajes(filaSeleccionada.id_conversacion, false);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'))
      .finally(() => setEnviando(false));
  }

  function devolverAIA() {
    if (!filaSeleccionada) return;
    const idConversacion = filaSeleccionada.id_conversacion;
    api
      .post(`/atencion-cliente/${idConversacion}/devolver-ia`)
      .then(() => {
        mostrar('Conversación devuelta a la IA', 'exito');
        refrescarSeleccionada(idConversacion);
        cargarLista(true);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }

  function cerrarConversacion() {
    if (!filaSeleccionada) return;
    const idConversacion = filaSeleccionada.id_conversacion;
    api
      .post(`/atencion-cliente/${idConversacion}/cerrar`)
      .then(() => {
        mostrar('Conversación cerrada', 'exito');
        refrescarSeleccionada(idConversacion);
        cargarLista(true);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'));
  }

  return (
    <div>
      <div>
        <h1 className="font-display text-xl font-semibold">Atención al cliente</h1>
        <p className="text-sm text-[var(--text-secondary)]">{total} conversaciones</p>
      </div>

      <div className="mt-4 flex h-[calc(100vh-4rem-5.5rem)] rounded-lg border border-[var(--surface-border)]">
        <div className="w-full max-w-[35%] min-w-[280px]">
          <BandejaConversaciones
            filas={filas}
            total={total}
            conteos={conteos}
            pestanaActiva={pestana}
            onCambiarPestana={cambiarPestana}
            idSeleccionado={idSeleccionado}
            onSeleccionar={seleccionar}
            cargando={cargando}
            onCargarMas={cargarMas}
          />
        </div>
        <div className="flex-1 bg-[var(--surface)]">
          <PanelChat
            conversacion={filaSeleccionada}
            mensajes={mensajes}
            cargandoMensajes={cargandoMensajes}
            aviso={aviso}
            esMia={filaSeleccionada?.personalAtiende?.id_personal === id_personal}
            textoMensaje={textoMensaje}
            onCambiarTexto={setTextoMensaje}
            onEnviar={enviarMensaje}
            enviando={enviando}
            onTomar={() => filaSeleccionada && tomar(filaSeleccionada)}
            onDevolverIA={devolverAIA}
            onCerrar={cerrarConversacion}
          />
        </div>
      </div>
    </div>
  );
}
