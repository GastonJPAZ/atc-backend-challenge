import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../../domain/ports/aquila-tu-cancha.client';

// Días a precargar (próximos 7, según el README).
const DAYS_TO_PREFETCH = 7;

// Cada cuántos segundos, por defecto, se repite el barrido.
const DEFAULT_WARMUP_INTERVAL_SECONDS = 60;

const SECOND_IN_MS = 1000;

// Precarga y mantiene caliente el cache.
@Injectable()
export class WarmupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WarmupService.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;
  // Evita barridos solapados.
  private sweeping = false;

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    config: ConfigService,
  ) {
    this.enabled =
      config.get<string>('WARMUP_ENABLED', 'true').toLowerCase() !== 'false';
    this.intervalMs =
      config.get<number>(
        'WARMUP_INTERVAL_SECONDS',
        DEFAULT_WARMUP_INTERVAL_SECONDS,
      ) * SECOND_IN_MS;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      this.logger.log('Warm-up deshabilitado (WARMUP_ENABLED=false)');
      return;
    }
    // Barrido inicial (sin esperar) + periódicos.
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), this.intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  // Recorre zonas -> clubs -> canchas -> slots (7 días) y (re)carga el cache.
  async sweep(): Promise<void> {
    if (this.sweeping) {
      return;
    }
    this.sweeping = true;
    const startedAt = Date.now();
    try {
      const zones = await this.safe('getZones', () => this.client.getZones());
      if (!zones) {
        return;
      }
      const dates = this.nextDates(DAYS_TO_PREFETCH);
      for (const zone of zones) {
        const clubs = await this.safe(`getClubs(${zone.placeid})`, () =>
          this.client.getClubs(zone.placeid),
        );
        if (!clubs) {
          continue;
        }
        for (const club of clubs) {
          const courts = await this.safe(`getCourts(${club.id})`, () =>
            this.client.getCourts(club.id),
          );
          if (!courts) {
            continue;
          }
          for (const court of courts) {
            for (const date of dates) {
              await this.safe(`getAvailableSlots(${club.id},${court.id})`, () =>
                this.client.getAvailableSlots(club.id, court.id, date),
              );
            }
          }
        }
      }
      const seconds = ((Date.now() - startedAt) / SECOND_IN_MS).toFixed(1);
      this.logger.log(`Warm-up completado en ${seconds}s`);
    } finally {
      this.sweeping = false;
    }
  }

  // Próximos `days` días desde hoy, a medianoche.
  private nextDates(days: number): Date[] {
    const today = moment().startOf('day');
    const dates: Date[] = [];
    for (let i = 0; i < days; i++) {
      dates.push(today.clone().add(i, 'days').toDate());
    }
    return dates;
  }

  // Ejecuta tolerando errores: los registra y sigue, sin abortar el barrido.
  private async safe<T>(
    label: string,
    fn: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Warm-up: fallo en ${label}: ${message}`);
      return undefined;
    }
  }
}
