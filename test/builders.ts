import { Club } from '../src/domain/model/club';
import { Court } from '../src/domain/model/court';
import { Slot } from '../src/domain/model/slot';

export const buildClub = (overrides: Partial<Club> = {}): Club => ({
  id: 1,
  permalink: 'club',
  name: 'Club',
  logo: 'logo.png',
  logo_url: 'http://logo',
  background: 'bg.jpg',
  background_url: 'http://bg',
  location: { name: 'loc', city: 'City', lat: '0', lng: '0' },
  zone: {
    id: 1,
    name: 'Zone',
    full_name: 'Zone, Prov, Country',
    placeid: 'placeid',
    country: { id: 1, name: 'Argentina', iso_code: 'ar' },
  },
  props: { sponsor: false, favorite: false, stars: '5.00', payment: false },
  attributes: [],
  openhours: [{ day_of_week: 6, open_time: 9, close_time: 24, open: true }],
  ...overrides,
});

export const buildCourt = (overrides: Partial<Court> = {}): Court => ({
  id: 1,
  name: 'Court',
  attributes: { floor: 'synthetic', light: true, roofed: true, beelup: false },
  sports: [],
  ...overrides,
});

export const buildSlot = (start: string, datePrefix = '2022-08-25'): Slot => ({
  price: 1000,
  duration: 60,
  datetime: `${datePrefix} ${start}`,
  start,
  end: '23:00',
  _priority: 0,
});
