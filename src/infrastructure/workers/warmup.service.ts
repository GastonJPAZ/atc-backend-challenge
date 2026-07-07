import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { AvailabilityService } from '../../domain/services/availability.service';

const DAYS_AHEAD = 7;

/**
 * Sync worker: recorre zones → clubs → courts → slots (próximos 7 días) al
 * arrancar y luego periódicamente. Todo con prioridad `low`: los refrescos
 * de fondo nunca compiten con un usuario esperando. Cuando la cache está
 * fresca el ciclo es puro cache-hit y no consume presupuesto del mock; lo
 * que está stale se revalida en background (deduplicado) y lo que falta se
 * trae respetando el rate limiter compartido.
 */
@Injectable()
export class WarmupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WarmupService.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly availability: AvailabilityService,
    config: ConfigService,
  ) {
    this.enabled =
      config.get('WARMUP_ENABLED', 'true') !== 'false' &&
      process.env.NODE_ENV !== 'test';
    this.intervalMs = parseInt(config.get('WARMUP_INTERVAL_MS', '60000'), 10);
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      this.logger.log('Warm-up disabled');
      return;
    }
 
    void this.cycle();
    this.timer = setInterval(() => void this.cycle(), this.intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async cycle(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    const startedAt = Date.now();
    try {
      const dates = Array.from({ length: DAYS_AHEAD }, (_, i) =>
        moment().add(i, 'days').format('YYYY-MM-DD'),
      );
      const zones = await this.availability.getZones('low');
      const placeIds = zones.length
        ? Array.from(new Set(zones.map((zone) => zone.placeid)))
        : await this.availability.getKnownPlaces();

      for (const placeId of placeIds) {
        const clubs = await this.availability.getClubs(placeId, 'low');
        for (const club of clubs) {
          const courts = await this.availability.getCourts(club.id, 'low');
          for (const court of courts) {
            for (const date of dates) {
              await this.availability.getSlots(club.id, court.id, date, 'low');
            }
          }
        }
      }
      this.logger.log(
        `Warm-up cycle finished in ${Date.now() - startedAt}ms (${
          placeIds.length
        } zones)`,
      );
    } catch (error) {
      this.logger.warn(`Warm-up cycle failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
