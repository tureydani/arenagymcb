'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import api from '@/utils/api';

function mensajeError(err: unknown): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Ocurrió un error';
}

// Escanea el QR del cliente con la cámara y registra la asistencia contra
// /api/asistencias/qr, que valida membresía vigente igual que el alta
// manual (GA-08). Se queda abierto tras un error para reintentar con otro
// cliente, y se cierra solo tras un registro exitoso.
export default function LectorQR({
  onRegistrada,
  onError,
}: {
  onRegistrada: () => void;
  onError: (mensaje: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procesandoRef = useRef(false);
  const [permisoError, setPermisoError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    let frameId: number;

    async function iniciar() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!activo) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        frameId = requestAnimationFrame(tick);
      } catch {
        setPermisoError('No se pudo acceder a la cámara. Revisa los permisos del navegador.');
      }
    }

    function tick() {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !procesandoRef.current) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imagen = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const codigo = jsQR(imagen.data, imagen.width, imagen.height);
          if (codigo?.data) {
            registrar(codigo.data);
          }
        }
      }
      if (activo) frameId = requestAnimationFrame(tick);
    }

    async function registrar(token: string) {
      procesandoRef.current = true;
      try {
        await api.post('/asistencias/qr', { token });
        onRegistrada();
      } catch (err) {
        onError(mensajeError(err));
      } finally {
        procesandoRef.current = false;
      }
    }

    iniciar();

    return () => {
      activo = false;
      cancelAnimationFrame(frameId);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (permisoError) {
    return <p className="text-sm text-[var(--danger)]">{permisoError}</p>;
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <video ref={videoRef} muted playsInline className="w-full rounded-md bg-black" />
      <canvas ref={canvasRef} className="hidden" />
      <p className="text-xs text-[var(--text-secondary)]">Apunta la cámara al QR del cliente.</p>
    </div>
  );
}
