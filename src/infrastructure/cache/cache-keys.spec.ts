import { toDateKey } from '../../shared/date/date-key';
import { cacheKeys, cacheTtlSeconds } from './cache-keys';

// Agregado por Iván Bazán: specs del contrato de claves. Parecen triviales, y ese es justamente
// el punto: las invariantes que nadie testea porque "son obvias" son las que se rompen en un
// refactor sin que nada avise, y el síntoma aparece dos fases después como disponibilidad
// desactualizada sin causa visible.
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

    // Si el client y las claves formatearan distinto, el caché guardaría bajo una fecha y
    // consultaría bajo otra. El desfase sería de un día y completamente silencioso.
    expect(cacheKeys.slots(1, 2, date)).toContain(toDateKey(date));
  });

  it('acepta indistintamente Date y string sin cambiar la clave', () => {
    expect(cacheKeys.slots(1, 2, '2022-08-19')).toBe(
      cacheKeys.slots(1, 2, new Date('2022-08-19T00:00:00')),
    );
  });
});

describe('cacheTtlSeconds', () => {
  // Agregado por Iván Bazán: invariante de la sección 5.4 del roadmap. Un índice que vence antes
  // que los datos que indexa pierde de vista claves que todavía están cacheadas, y la invalidación
  // de la Fase 5 deja de ser exhaustiva. Es una relación entre constantes que un cambio bien
  // intencionado de TTL puede romper sin que ningún otro test se entere.
  it('los índices viven más que la retención de los datos que indexan', () => {
    // Desde la Fase 4 la vida real de una clave de datos en Redis es la RETENCIÓN, no su frescura:
    // un valor vencido se conserva para poder servirlo como stale. Comparar contra la frescura
    // pasaría el test sin verificar el invariante que importa.
    expect(cacheTtlSeconds.index).toBeGreaterThan(cacheTtlSeconds.retention);
  });

  it('la retención sobrevive a la frescura de cualquier dato', () => {
    // Si la retención fuera menor que la frescura, un valor se borraría antes de vencer y el
    // fallback a stale no tendría nunca nada que servir.
    [
      cacheTtlSeconds.clubs,
      cacheTtlSeconds.courts,
      cacheTtlSeconds.slots,
    ].forEach((frescura) =>
      expect(cacheTtlSeconds.retention).toBeGreaterThan(frescura),
    );
  });

  it('los slots vencen antes que los estáticos', () => {
    // La disponibilidad muta con cada booking; nombre y logo del club, no. Hasta que entre la
    // invalidación por eventos de la Fase 5, este TTL es lo único que acota la staleness.
    expect(cacheTtlSeconds.slots).toBeLessThan(cacheTtlSeconds.clubs);
    expect(cacheTtlSeconds.slots).toBeLessThan(cacheTtlSeconds.courts);
  });

  it('toda clave tiene un TTL positivo', () => {
    Object.values(cacheTtlSeconds).forEach((ttl) =>
      expect(ttl).toBeGreaterThan(0),
    );
  });
});
