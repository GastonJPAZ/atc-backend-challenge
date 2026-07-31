import * as moment from 'moment';

import { Club } from '../../src/domain/model/club';
import { Court } from '../../src/domain/model/court';
import { Slot } from '../../src/domain/model/slot';
import { Zone } from '../../src/domain/model/zone';

const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

/**
 * Reemplaza al cliente HTTP en los tests e2e.
 *
 * Cuenta las requests (para verificar que el cache evita ir al origen) y
 * permite simular que la mock se cayó o que falla una cancha puntual.
 */
export class StubAlquilaTuCanchaClient {
  zones: Zone[] = [{ id: 1, name: 'Rosario', placeid: PLACE_ID }];

  clubs: Record<string, Club[]> = {
    [PLACE_ID]: [{ id: 1 }, { id: 2 }],
  };

  courts: Record<string, Court[]> = {
    '1': [{ id: 10 }, { id: 11 }],
    '2': [{ id: 20 }],
  };

  slots: Record<string, Slot[]> = {
    '1_10_2022-08-25': [slot('09:00')],
    '1_11_2022-08-25': [slot('10:00')],
    '2_20_2022-08-25': [slot('11:00')],
  };

  /** Simula la mock caída por completo. */
  down = false;
  /** Simula que falla una combinación cancha/fecha puntual. */
  failSlotsFor?: string;

  calls = 0;
  slotCalls = 0;

  async getZones(): Promise<Zone[]> {
    this.calls++;
    this.failIfDown();
    return this.zones;
  }

  async getClubs(placeId: string): Promise<Club[]> {
    this.calls++;
    this.failIfDown();
    return this.clubs[placeId] ?? [];
  }

  async getCourts(clubId: number): Promise<Court[]> {
    this.calls++;
    this.failIfDown();
    return this.courts[String(clubId)] ?? [];
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    this.calls++;
    this.slotCalls++;
    this.failIfDown();

    const key = `${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`;
    if (this.failSlotsFor === key) {
      throw new Error(`la mock no responde para ${key}`);
    }
    return this.slots[key] ?? [];
  }

  private failIfDown(): void {
    if (this.down) {
      throw new Error('la mock está caída');
    }
  }
}

function slot(start: string): Slot {
  return {
    price: 4000,
    duration: 60,
    datetime: `2022-08-25 ${start}`,
    start,
    end: '10:00',
    _priority: 0,
  };
}
