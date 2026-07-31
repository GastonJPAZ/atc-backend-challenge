import { crearRelojFalso } from './test-clock';
import { TokenBucket } from './token-bucket';

// Agregado por Iván Bazán: specs del token bucket, con reloj falso. Ningún test espera tiempo real.
describe('TokenBucket', () => {
  it('arranca lleno: no hay deuda con el upstream al levantar el servicio', async () => {
    const reloj = crearRelojFalso();
    const bucket = new TokenBucket({
      capacity: 3,
      refillPerMinute: 60,
      clock: reloj,
    });

    await bucket.acquire();
    await bucket.acquire();
    await bucket.acquire();

    expect(reloj.dormidas).toEqual([]);
  });

  it('cuando se agota, espera lo justo hasta el próximo token', async () => {
    const reloj = crearRelojFalso();
    // 60/min = 1 token por segundo
    const bucket = new TokenBucket({
      capacity: 1,
      refillPerMinute: 60,
      clock: reloj,
    });

    await bucket.acquire();
    await bucket.acquire();

    expect(reloj.dormidas).toEqual([1000]);
  });

  it('repone con el paso del tiempo', async () => {
    const reloj = crearRelojFalso();
    const bucket = new TokenBucket({
      capacity: 10,
      refillPerMinute: 60,
      clock: reloj,
    });

    await bucket.acquire();
    expect(bucket.disponibles).toBe(9);

    reloj.avanzar(5_000);
    expect(bucket.disponibles).toBe(10);
  });

  it('no acumula más allá de su capacidad', async () => {
    const reloj = crearRelojFalso();
    const bucket = new TokenBucket({
      capacity: 5,
      refillPerMinute: 60,
      clock: reloj,
    });

    reloj.avanzar(600_000);

    expect(bucket.disponibles).toBe(5);
  });

  // Agregado por Iván Bazán: el caso que importa de verdad. Un limiter que sólo funciona con
  // llamadas secuenciales no sirve para nada: la concurrencia es exactamente la condición bajo la
  // que existe. Sin la cadena de turnos, las 5 leerían el contador antes de que ninguna lo
  // decremente y saldrían todas juntas.
  it('bajo concurrencia no deja pasar más de lo permitido', async () => {
    const reloj = crearRelojFalso();
    const bucket = new TokenBucket({
      capacity: 2,
      refillPerMinute: 60,
      clock: reloj,
    });

    await Promise.all(Array.from({ length: 5 }, () => bucket.acquire()));

    // 2 salen gratis; las otras 3 esperan un segundo cada una.
    expect(reloj.dormidas).toEqual([1000, 1000, 1000]);
  });

  it('respeta el orden de llegada', async () => {
    const reloj = crearRelojFalso();
    const bucket = new TokenBucket({
      capacity: 1,
      refillPerMinute: 60,
      clock: reloj,
    });
    const orden: number[] = [];

    await Promise.all(
      [0, 1, 2].map(async (i) => {
        await bucket.acquire();
        orden.push(i);
      }),
    );

    expect(orden).toEqual([0, 1, 2]);
  });

  it('un límite inválido no lo deja inutilizable', async () => {
    const bucket = new TokenBucket({
      capacity: 0,
      refillPerMinute: 60,
      clock: crearRelojFalso(),
    });

    await expect(bucket.acquire()).resolves.toBeUndefined();
  });
});
