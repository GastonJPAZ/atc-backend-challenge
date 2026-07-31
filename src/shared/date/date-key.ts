import * as moment from 'moment';

// Agregado por Iván Bazán: ÚNICA normalización de fecha del sistema — la usan el client HTTP para
// el query param y el constructor de claves para el segmento de `slots:...`. Si cada lado formateara
// por su cuenta diferirían por zona horaria (`toISOString` convierte a UTC primero, así que al oeste
// de Greenwich una fecha local desde las 21:00 salta al día siguiente). El desfase es silencioso y
// se manifiesta como un caché que nunca acierta y una invalidación que borra claves inexistentes.
export function toDateKey(date: Date | string): string {
  return moment(date).format('YYYY-MM-DD');
}

// Último recurso de la invalidación cuando no hay índice de fechas.
export function dateKeyWindow(start: Date, days: number): string[] {
  return Array.from({ length: days }, (_, offset) =>
    toDateKey(moment(start).add(offset, 'days').toDate()),
  );
}
