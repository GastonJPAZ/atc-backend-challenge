import * as moment from 'moment';

// Agregado por Iván Bazán: ÚNICA función de normalización de fecha del sistema.
//
// Existe para que no haya dos. El client HTTP la usa para armar el query param `date` del mock, y
// el constructor de claves de caché la usa para el segmento de fecha de `slots:...`. Si cada lado
// formateara por su cuenta —`moment().format('YYYY-MM-DD')` acá y `toISOString().slice(0, 10)`
// allá— diferirían por zona horaria: `toISOString` convierte a UTC primero, así que en cualquier
// huso al oeste de Greenwich una fecha local a partir de las 21:00 se convierte en el día
// siguiente. El desfase es de un día, es silencioso, y se manifiesta como un caché que nunca
// acierta y una invalidación que borra claves que no existen.
//
// Vive en `shared/` porque la consumen dos módulos de infraestructura distintos (el client y el
// caché) y ninguno debe depender del otro.
export function toDateKey(date: Date | string): string {
  return moment(date).format('YYYY-MM-DD');
}

// Agregado por Iván Bazán: ventana de fechas consecutivas desde `start`, usada como último recurso
// por la invalidación cuando el índice de fechas no está disponible. Usa la misma normalización
// que todo lo demás, así que las claves que enumera son exactamente las que el caché pudo escribir.
export function dateKeyWindow(start: Date, days: number): string[] {
  return Array.from({ length: days }, (_, offset) =>
    toDateKey(moment(start).add(offset, 'days').toDate()),
  );
}
