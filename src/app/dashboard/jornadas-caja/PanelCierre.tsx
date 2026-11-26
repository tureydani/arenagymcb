'use client';

import { useEffect, useState } from 'react';
import api from '@/utils/api';
import Button from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import Tarjeta from './Tarjeta';
import { descargarArchivo } from './descargas';

type AnulacionPosterior = {
  origen: 'PAGO' | 'VENTA' | 'MOVIMIENTO';
  id: number;
  motivo: string;
  anulado_por: string;
  anulado_at: string;
  monto: string;
};

type Resumen = {
  estado: 'ABIERTA' | 'CERRADA';
  saldo_inicial_efectivo: string;
  ingresos_efectivo: string;
  ingresos_qr: string;
  ingresos_transferencia: string;
  ingresos_tarjeta: string;
  otros_ingresos_efectivo: string;
  egresos_efectivo: string;
  efectivo_esperado: string;
  efectivo_contado: string | null;
  diferencia: string | null;
  anulaciones_posteriores: { cantidad: number; monto: string; detalle: AnulacionPosterior[] } | null;
};

export default function PanelCierre({ idJornada }: { idJornada: number }) {
  const { mostrar } = useToast();
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let activo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true);
    api
      .get(`/jornadas-caja/${idJornada}/resumen`)
      .then(({ data }) => {
        if (activo) setResumen(data);
      })
      .catch(() => {
        if (activo) setError(true);
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [idJornada]);

  if (cargando) {
    return <p className="text-sm text-[var(--text-secondary)]">Cargando…</p>;
  }

  if (error || !resumen) {
    return <p className="text-sm text-[var(--danger)]">No se pudo cargar el resumen de esta jornada.</p>;
  }

  const diferencia = resumen.diferencia === null ? null : Number(resumen.diferencia);
  const anulaciones = resumen.anulaciones_posteriores;

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tarjeta titulo="Saldo inicial" valor={resumen.saldo_inicial_efectivo} />
        <Tarjeta titulo="Ingresos efectivo" valor={resumen.ingresos_efectivo} />
        <Tarjeta titulo="Ingresos QR" valor={resumen.ingresos_qr} />
        <Tarjeta
          titulo="Ingresos tarjeta/transf."
          valor={(Number(resumen.ingresos_tarjeta) + Number(resumen.ingresos_transferencia)).toFixed(2)}
        />
        <Tarjeta titulo="Otros ingresos efectivo" valor={resumen.otros_ingresos_efectivo} />
        <Tarjeta titulo="Egresos" valor={resumen.egresos_efectivo} />
        <Tarjeta titulo="Efectivo esperado" valor={resumen.efectivo_esperado} destacado />
        {resumen.efectivo_contado !== null && <Tarjeta titulo="Efectivo contado" valor={resumen.efectivo_contado} />}
      </div>

      {diferencia !== null && (
        <p
          className="mt-3 text-sm font-semibold"
          style={{ color: diferencia === 0 ? 'var(--success)' : 'var(--danger)' }}
        >
          Diferencia: Bs {diferencia.toFixed(2)}
        </p>
      )}

      {anulaciones && anulaciones.cantidad > 0 && (
        <p className="mt-2 rounded-md bg-[var(--warning-bg)] px-3 py-2 text-sm text-[var(--warning)]">
          {anulaciones.cantidad} anulación(es) posteriores al cierre, por Bs {Number(anulaciones.monto).toFixed(2)}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <Button
          variante="secondary"
          onClick={() =>
            descargarArchivo(`/api/jornadas-caja/${idJornada}/reporte.pdf`, `jornada-${idJornada}.pdf`).catch((err) =>
              mostrar((err as Error).message, 'error')
            )
          }
        >
          Descargar PDF
        </Button>
        <Button
          variante="secondary"
          onClick={() =>
            descargarArchivo(`/api/jornadas-caja/${idJornada}/reporte.csv`, `jornada-${idJornada}.csv`).catch((err) =>
              mostrar((err as Error).message, 'error')
            )
          }
        >
          Descargar CSV
        </Button>
      </div>
    </div>
  );
}
