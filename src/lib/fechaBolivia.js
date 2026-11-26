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

export function fechaHoraBolivia(fecha) {
  return new Date(fecha).toLocaleString('es-BO', { timeZone: ZONA_BOLIVIA });
}
