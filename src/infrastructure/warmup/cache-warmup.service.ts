import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../../domain/ports/aquila-tu-cancha.client';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../../domain/ports/availability-cache.port';
import { RequestPriority } from '../../domain/ports/request-priority';
import { SlotsRefresher } from '../../domain/services/slots-refresher.service';
import { nextDays } from '../../domain/services/upcoming-dates';

@Injectable()
export class CacheWarmupService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(CacheWarmupService.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private readonly cache: AvailabilityCache,
    private readonly slotsRefresher: SlotsRefresher,
    config: ConfigService,
  ) {
    this.enabled = config.get('WARMUP_ENABLED', 'true') !== 'false';
    this.intervalMs =
      parseInt(config.get('WARMUP_INTERVAL_MINUTES', '360'), 10) * 60 * 1000;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.runSafely();
    this.timer = setInterval(() => this.runSafely(), this.intervalMs);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private runSafely(): void {
    this.warmUp().catch((error) =>
      this.logger.warn(`Cache warm-up failed: ${error}`),
    );
  }

  private async warmUp(): Promise<void> {
    this.logger.log('Starting cache warm-up');
    const zones = await this.client.getZones(RequestPriority.BACKGROUND);
    for (const zone of zones) {
      await this.warmUpPlace(zone.placeid);
    }
    this.logger.log('Cache warm-up finished');
  }

  private async warmUpPlace(placeId: string): Promise<void> {
    const clubs = await this.getOrFetchClubs(placeId);
    for (const club of clubs) {
      const courts = await this.getOrFetchCourts(club.id);
      for (const court of courts) {
        await this.warmUpSlots(club.id, court.id);
      }
    }
  }

  private async getOrFetchClubs(placeId: string) {
    const cached = await this.cache.getClubs(placeId);
    if (cached) {
      return cached.value;
    }
    const clubs = await this.client.getClubs(
      placeId,
      RequestPriority.BACKGROUND,
    );
    await this.cache.saveClubs(placeId, clubs);
    return clubs;
  }

  private async getOrFetchCourts(clubId: number) {
    const cached = await this.cache.getCourts(clubId);
    if (cached) {
      return cached.value;
    }
    const courts = await this.client.getCourts(
      clubId,
      RequestPriority.BACKGROUND,
    );
    await this.cache.saveCourts(clubId, courts);
    return courts;
  }

  private async warmUpSlots(clubId: number, courtId: number): Promise<void> {
    for (const date of nextDays()) {
      const cached = await this.cache.getSlots(clubId, courtId, date);
      if (!cached) {
        await this.slotsRefresher.refreshSlots(
          clubId,
          courtId,
          date,
          RequestPriority.BACKGROUND,
        );
      }
    }
  }
}
