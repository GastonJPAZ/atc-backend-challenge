import { ConfigService } from '@nestjs/config';

import { AtcUpstreamError } from '../../domain/errors/atc-upstream.error';
import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CircuitOpenError } from '../../shared/resilience/circuit-breaker';
import {
  esTransitorio,
  ResilientAlquilaTuCanchaClient,
} from './resilient-alquila-tu-cancha.client';

// Agregado por Iván Bazán: las primitivas tienen sus propios tests; acá se verifica que estén
// COMPUESTAS bien, que es donde se cometen los errores: el orden entre ellas y qué error dispara
// qué. El backoff va en 0 — se afirma la cantidad de intentos y el corte, no la duración.

const upstreamError = (status?: number) =>
  new AtcUpstreamError('op', new Error('falló'), status);

describe('ResilientAlquilaTuCanchaClient', () => {
  let upstream: FakeUpstream;

  const construir = (config: Record<string, number> = {}) => {
    const valores: Record<string, number> = {
      ATC_RETRY_BASE_DELAY_MS: 0,
      ATC_RETRY_MAX_DELAY_MS: 0,
      ...config,
    };
    const configService = {
      get: <T>(clave: string, porDefecto: T) =>
        (clave in valores ? valores[clave] : porDefecto) as unknown as T,
    } as unknown as ConfigService;
    return new ResilientAlquilaTuCanchaClient(upstream, configService);
  };

  beforeEach(() => {
    upstream = new FakeUpstream();
  });

  describe('camino feliz', () => {
    it('delega y devuelve el resultado sin alterarlo', async () => {
      upstream.clubs = [{ id: 1 } as Club];

      await expect(construir().getClubs('place-1')).resolves.toEqual([
        { id: 1 },
      ]);
      expect(upstream.llamadas).toBe(1);
    });

    it('cubre las tres operaciones del puerto', async () => {
      const client = construir();

      await client.getClubs('place-1');
      await client.getCourts(1);
      await client.getAvailableSlots(1, 2, new Date('2022-08-19'));

      expect(upstream.llamadas).toBe(3);
    });
  });

  describe('retry sobre errores transitorios', () => {
    it('reintenta un 429 y devuelve cuando el upstream se recupera', async () => {
      upstream.fallarLasPrimeras(2, upstreamError(429));
      upstream.courts = [{ id: 7 } as Court];

      await expect(construir().getCourts(1)).resolves.toEqual([{ id: 7 }]);
      expect(upstream.llamadas).toBe(3);
    });

    it('reintenta un 503', async () => {
      upstream.fallarLasPrimeras(1, upstreamError(503));

      await expect(construir().getCourts(1)).resolves.toEqual([]);
      expect(upstream.llamadas).toBe(2);
    });

    it('reintenta un timeout (error sin status)', async () => {
      upstream.fallarLasPrimeras(1, upstreamError(undefined));

      await expect(construir().getCourts(1)).resolves.toEqual([]);
      expect(upstream.llamadas).toBe(2);
    });

    it('NO reintenta un 404: falla al primer intento', async () => {
      upstream.fallarSiempre(upstreamError(404));

      await expect(construir().getClubs('place-1')).rejects.toBeInstanceOf(
        AtcUpstreamError,
      );
      expect(upstream.llamadas).toBe(1);
    });

    it('respeta el tope de intentos configurado', async () => {
      upstream.fallarSiempre(upstreamError(500));

      await expect(
        construir({ ATC_RETRY_MAX_ATTEMPTS: 2 }).getCourts(1),
      ).rejects.toBeInstanceOf(AtcUpstreamError);
      expect(upstream.llamadas).toBe(2);
    });
  });

  describe('circuit breaker', () => {
    it('tras N fallos corta sin volver a tocar el upstream', async () => {
      upstream.fallarSiempre(upstreamError(500));
      const client = construir({
        ATC_RETRY_MAX_ATTEMPTS: 1,
        ATC_BREAKER_THRESHOLD: 3,
      });

      for (let i = 0; i < 3; i++) {
        await expect(client.getCourts(1)).rejects.toBeInstanceOf(
          AtcUpstreamError,
        );
      }
      const llamadasAntes = upstream.llamadas;

      await expect(client.getCourts(1)).rejects.toBeInstanceOf(
        CircuitOpenError,
      );

      expect(upstream.llamadas).toBe(llamadasAntes);
    });

    // Agregado por Iván Bazán: el breaker cuenta INTENTOS y no operaciones, porque su chequeo va
    // adentro del retry. Con el chequeo afuera, las 24 llamadas de un fan-out lo atraviesan
    // simultáneamente con el circuito cerrado y el corte no sirve de nada.
    it('el breaker cuenta intentos, así que corta durante la propia ráfaga', async () => {
      upstream.fallarSiempre(upstreamError(500));
      const client = construir({
        ATC_RETRY_MAX_ATTEMPTS: 3,
        ATC_BREAKER_THRESHOLD: 2,
      });

      await expect(client.getCourts(1)).rejects.toBeInstanceOf(
        CircuitOpenError,
      );
      expect(upstream.llamadas).toBe(2);
    });

    it('un circuito abierto no se reintenta: corta la operación de inmediato', async () => {
      upstream.fallarSiempre(upstreamError(500));
      const client = construir({
        ATC_RETRY_MAX_ATTEMPTS: 5,
        ATC_BREAKER_THRESHOLD: 1,
      });

      await expect(client.getCourts(1)).rejects.toBeInstanceOf(
        CircuitOpenError,
      );
      expect(upstream.llamadas).toBe(1);
    });
  });

  describe('clasificación de errores', () => {
    it.each([
      [429, true],
      [500, true],
      [503, true],
      [undefined, true],
      [400, false],
      [404, false],
      [422, false],
    ])('status %s ⇒ transitorio: %s', (status, esperado) => {
      expect(esTransitorio(upstreamError(status as number))).toBe(esperado);
    });

    it('un error ajeno al client HTTP no se reintenta', () => {
      expect(esTransitorio(new Error('cualquier cosa'))).toBe(false);
    });
  });
});

class FakeUpstream implements AlquilaTuCanchaClient {
  llamadas = 0;
  clubs: Club[] = [];
  courts: Court[] = [];
  slots: Slot[] = [];

  private fallosRestantes = 0;
  private error?: unknown;
  private siempre = false;

  fallarLasPrimeras(cantidad: number, error: unknown): void {
    this.fallosRestantes = cantidad;
    this.error = error;
  }

  fallarSiempre(error: unknown): void {
    this.siempre = true;
    this.error = error;
  }

  async getClubs(): Promise<Club[]> {
    this.registrar();
    return this.clubs;
  }

  async getCourts(): Promise<Court[]> {
    this.registrar();
    return this.courts;
  }

  async getAvailableSlots(): Promise<Slot[]> {
    this.registrar();
    return this.slots;
  }

  private registrar(): void {
    this.llamadas++;
    if (this.siempre || this.fallosRestantes > 0) {
      this.fallosRestantes--;
      throw this.error;
    }
  }
}
