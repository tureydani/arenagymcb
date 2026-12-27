'use client';

import { useEffect, useState } from 'react';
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
import { IconBan, IconCheck, IconEye, IconPencil } from '@/components/ui/icons';
import api from '@/utils/api';
import { usePersonal } from '@/app/dashboard/DashboardShell';
import { tienePermiso, ENTRENADOR } from '@/lib/auth/permisos';

type Cliente = {
  id_cliente: number;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string | null;
  fecha_nacimiento: string;
  consentimiento_at?: string | null;
  consentimiento_revocado_at?: string | null;
  consentimiento_vigente?: boolean;
  activo: boolean;
};

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}

export default function ClientesPage() {
  const { filas, total, page, limit, q, cargando, setPage, buscar, crear, actualizar, recargar } =
    useCrudResource<Cliente>('clientes');
  const { mostrar } = useToast();
  const { roles } = usePersonal();
  const puedeEditar = tienePermiso(roles, 'clientes', 'editar');

  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Cliente | null>(null);
  const [cambiandoEstado, setCambiandoEstado] = useState<Cliente | null>(null);
  const [otorgandoConsentimiento, setOtorgandoConsentimiento] = useState<Cliente | null>(null);
  const [revocandoConsentimiento, setRevocandoConsentimiento] = useState<Cliente | null>(null);
  const [viendoCodigo, setViendoCodigo] = useState<Cliente | null>(null);

  function abrirCrear() {
    setEditando(null);
    setModalAbierto(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const datos = {
      nombre: form.get('nombre') as string,
      apellido: form.get('apellido') as string,
      telefono: form.get('telefono') as string,
      email: (form.get('email') as string) || null,
      fecha_nacimiento: form.get('fecha_nacimiento') as string,
    };

    try {
      if (editando) {
        await actualizar(editando.id_cliente, datos);
        mostrar('Datos actualizados');
      } else {
        await crear(datos);
        mostrar('Cliente registrado');
      }
      setModalAbierto(false);
    } catch (err) {
      const mensaje =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        (editando ? 'No se pudo actualizar' : 'No se pudo registrar el cliente');
      mostrar(mensaje, 'error');
    }
  }

  async function cambiarEstado() {
    if (!cambiandoEstado) return;
    await actualizar(cambiandoEstado.id_cliente, { activo: !cambiandoEstado.activo });
    mostrar(cambiandoEstado.activo ? 'Cliente desactivado' : 'Cliente activado');
  }

  async function otorgarConsentimiento(version?: string) {
    if (!otorgandoConsentimiento) return;
    try {
      await api.patch(`/clientes/${otorgandoConsentimiento.id_cliente}/consentimiento`, {
        accion: 'OTORGAR',
        version,
      });
      await recargar();
      mostrar('Consentimiento registrado');
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  async function revocarConsentimiento() {
    if (!revocandoConsentimiento) return;
    try {
      await api.patch(`/clientes/${revocandoConsentimiento.id_cliente}/consentimiento`, { accion: 'REVOCAR' });
      await recargar();
      mostrar('Consentimiento revocado');
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  function estadoConsentimiento(c: Cliente): 'FIRMADO' | 'REVOCADO' | 'PENDIENTE' {
    // ENTRENADOR-only recibe solo `consentimiento_vigente` (sin consentimiento_at/
    // consentimiento_revocado_at, ocultos por privacidad en /api/clientes).
    if (typeof c.consentimiento_vigente === 'boolean') {
      return c.consentimiento_vigente ? 'FIRMADO' : 'PENDIENTE';
    }
    if (!c.consentimiento_at) return 'PENDIENTE';
    return c.consentimiento_revocado_at ? 'REVOCADO' : 'FIRMADO';
  }

  const columnas: Columna<Cliente>[] = [
    { key: 'nombre', header: 'Nombre', render: (c) => `${c.nombre} ${c.apellido}` },
    { key: 'telefono', header: 'Teléfono', render: (c) => c.telefono },
    { key: 'email', header: 'Email', render: (c) => c.email ?? '—' },
    {
      key: 'consentimiento',
      header: 'Consentimiento',
      align: 'center',
      render: (c) => {
        const estado = estadoConsentimiento(c);
        const estilos =
          estado === 'FIRMADO'
            ? 'bg-[var(--success-bg)] text-[var(--success)]'
            : estado === 'REVOCADO'
              ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
              : 'bg-[var(--warning-bg)] text-[var(--warning)]';
        return (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${estilos}`}>
            {estado === 'FIRMADO' ? 'Firmado' : estado === 'REVOCADO' ? 'Revocado' : 'Pendiente'}
          </span>
        );
      },
    },
    {
      key: 'activo',
      header: 'Estado',
      align: 'center',
      render: (c) => (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            c.activo ? 'bg-[var(--success-bg)] text-[var(--success)]' : 'bg-[var(--danger-bg)] text-[var(--danger)]'
          }`}
        >
          {c.activo ? 'Activo' : 'Inactivo'}
        </span>
      ),
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Clientes</h1>
          <p className="text-sm text-[var(--text-secondary)]">{total} clientes registrados</p>
        </div>
        {puedeEditar && <Button onClick={abrirCrear}>+ Agregar cliente</Button>}
      </div>

      <div className="mt-4">
        <SearchBar value={q} onChange={buscar} placeholder="Buscar por nombre o teléfono…" />
      </div>

      <div className="mt-4 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)]">
        <DataTable
          columnas={columnas}
          filas={filas}
          idKey={(c) => c.id_cliente}
          cargando={cargando}
          mensajeVacio="No hay clientes registrados."
          acciones={(c) => (
            <>
              {puedeEditar && (
                <RowActionButton
                  titulo="Editar"
                  onClick={() => {
                    setEditando(c);
                    setModalAbierto(true);
                  }}
                >
                  <IconPencil />
                </RowActionButton>
              )}
              {puedeEditar && (
                <RowActionButton titulo="Código de activación" onClick={() => setViendoCodigo(c)}>
                  <IconEye />
                </RowActionButton>
              )}
              {puedeEditar && (
                <RowActionButton
                  titulo={c.activo ? 'Desactivar' : 'Activar'}
                  tono={c.activo ? 'danger' : 'neutral'}
                  onClick={() => setCambiandoEstado(c)}
                >
                  {c.activo ? <IconBan /> : <IconCheck />}
                </RowActionButton>
              )}
              {estadoConsentimiento(c) === 'FIRMADO' ? (
                <RowActionButton titulo="Revocar consentimiento" tono="danger" onClick={() => setRevocandoConsentimiento(c)}>
                  <IconBan />
                </RowActionButton>
              ) : (
                <RowActionButton titulo="Registrar consentimiento" onClick={() => setOtorgandoConsentimiento(c)}>
                  <IconCheck />
                </RowActionButton>
              )}
            </>
          )}
        />
        <Pagination page={page} limit={limit} total={total} onPageChange={setPage} />
      </div>

      {modalAbierto && (
        <Modal titulo={editando ? 'Editar cliente' : 'Agregar cliente'} onClose={() => setModalAbierto(false)}>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <FormField label="Nombre">
              <input name="nombre" required defaultValue={editando?.nombre} className={inputClass} />
            </FormField>
            <FormField label="Apellido">
              <input name="apellido" required defaultValue={editando?.apellido} className={inputClass} />
            </FormField>
            <FormField label="Teléfono">
              <input name="telefono" required defaultValue={editando?.telefono} className={inputClass} />
            </FormField>
            <FormField label="Email (opcional)">
              <input name="email" type="email" defaultValue={editando?.email ?? ''} className={inputClass} />
            </FormField>
            <FormField label="Fecha de nacimiento">
              <input
                name="fecha_nacimiento"
                type="date"
                required
                defaultValue={editando?.fecha_nacimiento}
                className={inputClass}
              />
            </FormField>

            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Button>
              <Button type="submit">Guardar</Button>
            </div>
          </form>
        </Modal>
      )}

      {cambiandoEstado && (
        <ConfirmDialog
          titulo={cambiandoEstado.activo ? 'Desactivar cliente' : 'Activar cliente'}
          descripcion={`¿Confirmas ${cambiandoEstado.activo ? 'desactivar' : 'activar'} a ${cambiandoEstado.nombre} ${cambiandoEstado.apellido}?`}
          tono="warning"
          onConfirm={cambiarEstado}
          onClose={() => setCambiandoEstado(null)}
        />
      )}

      {otorgandoConsentimiento && (
        <Modal titulo="Registrar consentimiento informado" onClose={() => setOtorgandoConsentimiento(null)} ancho="max-w-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              otorgarConsentimiento(form.get('version') as string).then(() => setOtorgandoConsentimiento(null));
            }}
            className="flex flex-col gap-3"
          >
            <p className="text-sm text-[var(--text-secondary)]">
              Confirma que {otorgandoConsentimiento.nombre} {otorgandoConsentimiento.apellido} firmó el consentimiento
              informado (requerido para evaluaciones físicas y rutinas con IA).
            </p>
            {roles?.includes(ENTRENADOR) && (
              <p className="text-sm text-[var(--text-secondary)]">
                La IA que genera las rutinas solo recibe medidas y datos físicos, nunca el nombre del cliente: su
                identidad no se comparte en ningún momento.
              </p>
            )}
            <FormField label="Versión del documento firmado">
              <input name="version" required defaultValue="v1.0" className={inputClass} />
            </FormField>
            <div className="mt-2 flex justify-end gap-2">
              <Button variante="secondary" onClick={() => setOtorgandoConsentimiento(null)}>
                Cancelar
              </Button>
              <Button type="submit">Registrar</Button>
            </div>
          </form>
        </Modal>
      )}

      {revocandoConsentimiento && (
        <ConfirmDialog
          titulo="Revocar consentimiento"
          descripcion={`¿Confirmas revocar el consentimiento informado de ${revocandoConsentimiento.nombre} ${revocandoConsentimiento.apellido}? No podrá tener nuevas evaluaciones ni rutinas con IA hasta que lo firme de nuevo.`}
          tono="danger"
          onConfirm={revocarConsentimiento}
          onClose={() => setRevocandoConsentimiento(null)}
        />
      )}

      {viendoCodigo && <CodigoActivacionModal cliente={viendoCodigo} onClose={() => setViendoCodigo(null)} />}
    </div>
  );
}

type EstadoCodigo = {
  activada: boolean;
  codigo_activacion: string | null;
  codigo_activacion_expira: string | null;
};

function vencido(estado: EstadoCodigo | null): boolean {
  if (!estado?.codigo_activacion_expira) return false;
  return new Date(estado.codigo_activacion_expira) < new Date();
}

function CodigoActivacionModal({ cliente, onClose }: { cliente: Cliente; onClose: () => void }) {
  const { mostrar } = useToast();
  const [cargando, setCargando] = useState(true);
  const [estado, setEstado] = useState<EstadoCodigo | null>(null);

  useEffect(() => {
    let activo = true;
    api
      .get(`/clientes/${cliente.id_cliente}/codigo-activacion`)
      .then((res) => {
        if (activo) setEstado(res.data);
      })
      .catch((err) => mostrar(mensajeError(err), 'error'))
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [cliente.id_cliente, mostrar]);

  async function regenerar() {
    try {
      const res = await api.post(`/clientes/${cliente.id_cliente}/codigo-activacion`);
      setEstado(res.data);
      mostrar('Código regenerado');
    } catch (err) {
      mostrar(mensajeError(err), 'error');
    }
  }

  return (
    <Modal titulo="Código de activación" onClose={onClose} ancho="max-w-sm">
      {cargando ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando…</p>
      ) : estado?.activada ? (
        <p className="text-sm text-[var(--text-secondary)]">Esta cuenta ya fue activada.</p>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <p
            className={`font-mono text-2xl font-semibold ${
              vencido(estado) ? 'text-[var(--text-secondary)] line-through' : ''
            }`}
          >
            {estado?.codigo_activacion}
          </p>
          {vencido(estado) ? (
            <p className="text-sm font-medium text-[var(--danger)]">Código vencido — genera uno nuevo</p>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">
              Vence el {estado?.codigo_activacion_expira ? new Date(estado.codigo_activacion_expira).toLocaleString() : '—'}
            </p>
          )}
          <Button onClick={regenerar}>Generar nuevo código</Button>
        </div>
      )}
    </Modal>
  );
}
