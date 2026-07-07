// Datos fijos tomados de mock/data/*.json — mantenerlos en sync si cambian los fixtures.
export const PLACE_IDS = [
  'ChIJoYUAHyvmopUR4xJzVPBE_Lw',
  'ChIJW9fXNZNTtpURV6VYAumGQOw',
];

export const CLUB_COURTS = [
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 137, courtId: 490 },
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 137, courtId: 491 },
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 137, courtId: 492 },
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 137, courtId: 493 },
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 609, courtId: 1883 },
  { placeId: 'ChIJoYUAHyvmopUR4xJzVPBE_Lw', clubId: 742, courtId: 2468 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 166, courtId: 733 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 166, courtId: 734 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 166, courtId: 735 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 555, courtId: 1707 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 555, courtId: 1708 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 679, courtId: 2196 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 643, courtId: 2002 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 643, courtId: 2003 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 623, courtId: 1938 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 623, courtId: 1939 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 623, courtId: 1940 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 623, courtId: 1941 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 598, courtId: 1840 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 598, courtId: 1841 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 578, courtId: 1785 },
  { placeId: 'ChIJW9fXNZNTtpURV6VYAumGQOw', clubId: 578, courtId: 1786 },
];

const CLUB_UPDATE_FIELDS = ['attributes', 'openhours', 'logo_url', 'background_url'];
const COURT_UPDATE_FIELDS = ['attributes', 'name'];

export function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function randomSubset(items) {
  return items.filter(() => Math.random() > 0.5);
}

export function randomDateWithinNext7Days() {
  const offsetDays = Math.floor(Math.random() * 7);
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function randomSlot(date) {
  const startHour = 8 + Math.floor(Math.random() * 14); // 08:00–21:00
  const start = `${String(startHour).padStart(2, '0')}:00`;
  const end = `${String(startHour + 1).padStart(2, '0')}:00`;
  return {
    price: 3000 + Math.floor(Math.random() * 3) * 1000,
    duration: 60,
    datetime: `${date} ${start}`,
    start,
    end,
    _priority: 0,
  };
}

export function randomEvent() {
  const { placeId, clubId, courtId } = randomItem(CLUB_COURTS);
  const roll = Math.random();
  const date = randomDateWithinNext7Days();

  if (roll < 0.3) {
    return { type: 'booking_created', clubId, courtId, slot: randomSlot(date) };
  }
  if (roll < 0.6) {
    return { type: 'booking_cancelled', clubId, courtId, slot: randomSlot(date) };
  }
  if (roll < 0.9) {
    return {
      type: 'court_updated',
      clubId,
      courtId,
      fields: randomSubset(COURT_UPDATE_FIELDS),
    };
  }
  return {
    type: 'club_updated',
    clubId,
    fields: randomSubset(CLUB_UPDATE_FIELDS),
  };
}
