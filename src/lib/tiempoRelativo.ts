// Tiempo relativo para la bandeja de atencion al cliente: hora del
// ultimo mensaje, tiempo de espera de una pendiente, etc. No usa libreria
// externa, el proyecto no tiene una.
export function tiempoRelativo(fecha: string | Date, ahora: Date = new Date()): string {
  const diffMs = ahora.getTime() - new Date(fecha).getTime();
  const diffSeg = Math.floor(diffMs / 1000);

  if (diffSeg < 60) return 'ahora';

  const diffMin = Math.floor(diffSeg / 60);
  if (diffMin < 60) return `hace ${diffMin} min`;

  const diffHoras = Math.floor(diffMin / 60);
  if (diffHoras < 24) return `hace ${diffHoras} h`;

  const diffDias = Math.floor(diffHoras / 24);
  return `hace ${diffDias} d`;
}

export default tiempoRelativo;
