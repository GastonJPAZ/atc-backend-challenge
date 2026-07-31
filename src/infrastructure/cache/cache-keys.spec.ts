import { toDateKey } from '../../shared/date/date-key';
import { cacheKeys, cacheTtlSeconds } from './cache-keys';

// Agregado por Iván Bazán: parecen triviales, y ese es el punto — las invariantes que nadie testea
// porque "son obvias" se rompen en un refactor sin que nada avise, y el síntoma aparece mucho
// después como disponibilidad desactualizada sin causa visible.
describe('cacheKeys', () => {
  it('arma las claves de datos con la forma acordada', () => {
    expect(cacheKeys.clubs('ChIJ123')).toBe('clubs:ChIJ123');
    expect(cacheKeys.courts(578)).toBe('courts:578');
    expect(cacheKeys.slots(578, 1786, new Date('2022-08-19T12:00:00Z'))).toBe(
      'slots:578:1786:2022-08-19',
    );
  });

  it('arma las claves de índice con el prefijo idx:', () => {
    expect(cacheKeys.clubPlace(578)).toBe('idx:club-place:578');
    expect(cacheKeys.courtIds(578)).toBe('idx:court-ids:578');
    expect(cacheKeys.slotDates(578, 1786)).toBe('idx:slot-dates:578:1786');
  });

  it('normaliza la fecha con la MISMA función que usa el client HTTP', () => {
    const date = new Date('2022-08-19T12:00:00Z');

    expect(cacheKeys.slots(1, 2, date)).toContain(toDateKey(date));
  });

  it('acepta indistintamente Date y string sin cambiar la clave', () => {
    expect(cacheKeys.slots(1, 2, '2022-08-19')).toBe(
      cacheKeys.slots(1, 2, new Date('2022-08-19T00:00:00')),
    );
  });
});

describe('cacheTtlSeconds', () => {
  // Agregado por Iván Bazán: un índice que vence antes que los datos que indexa pierde de vista
  // claves todavía cacheadas y la invalidación deja de ser exhaustiva. Es una relación entre
  // constantes que un cambio bien intencionado de TTL rompe sin que ningún otro test se entere.
  it('los índices viven más que la retención de los datos que indexan', () => {
    expect(cacheTtlSeconds.index).toBeGreaterThan(cacheTtlSeconds.retention);
  });

  it('la retención sobrevive a la frescura de cualquier dato', () => {
    [
      cacheTtlSeconds.clubs,
      cacheTtlSeconds.courts,
      cacheTtlSeconds.slots,
    ].forEach((frescura) =>
      expect(cacheTtlSeconds.retention).toBeGreaterThan(frescura),
    );
  });

  it('los slots vencen antes que los estáticos', () => {
    expect(cacheTtlSeconds.slots).toBeLessThan(cacheTtlSeconds.clubs);
    expect(cacheTtlSeconds.slots).toBeLessThan(cacheTtlSeconds.courts);
  });

  it('toda clave tiene un TTL positivo', () => {
    Object.values(cacheTtlSeconds).forEach((ttl) =>
      expect(ttl).toBeGreaterThan(0),
    );
  });
});
