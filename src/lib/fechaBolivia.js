const ZONA_BOLIVIA = 'America/La_Paz';

/**
 * `toISOString`/`toLocale*String` sin `timeZone` usan la del servidor
 * (UTC en Vercel), no la de Bolivia -- un movimiento de la noche cambia
 * de día en los reportes. Centralizado aquí para que el PDF y el CSV
 * nunca se desincronicen en cómo parten fecha/hora.
 */
export function fechaBoliviaISO(fecha) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_BOLIVIA }).format(new Date(fecha));
}

export function horaBolivia(fecha) {
  return new Date(fecha).toLocaleTimeString('es-BO', { timeZone: ZONA_BOLIVIA });
}

/** Igual que horaBolivia pero en formato 24h (p. ej. "19:48:10"), para el CSV. */
export function horaBolivia24(fecha) {
  return new Date(fecha).toLocaleTimeString('es-BO', {
    timeZone: ZONA_BOLIVIA,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function fechaHoraBolivia(fecha) {
  return new Date(fecha).toLocaleString('es-BO', { timeZone: ZONA_BOLIVIA });
}
