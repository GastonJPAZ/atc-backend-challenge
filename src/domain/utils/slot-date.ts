import * as moment from 'moment';

import { Slot } from '../model/slot';

/**
 * Devuelve la fecha (YYYY-MM-DD) de un slot.
 *
 * Los eventos de reserva no traen la fecha por separado: viene adentro del
 * `datetime` del slot, con formato "YYYY-MM-DD HH:mm".
 */
export function dateOf(slot: Slot): string {
  return moment(slot.datetime, 'YYYY-MM-DD HH:mm').format('YYYY-MM-DD');
}
