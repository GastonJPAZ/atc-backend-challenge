import { Inject, Injectable, Logger } from '@nestjs/common';
import * as moment from 'moment';

import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache.port';
import { RequestPriority } from '../ports/request-priority';

@Injectable()
export class SlotsRefresher {
  private readonly logger = new Logger(SlotsRefresher.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private readonly cache: AvailabilityCache,
  ) {}

  async refreshSlots(
    clubId: number,
    courtId: number,
    date: string,
    priority: RequestPriority,
  ): Promise<void> {
    try {
      const slots = await this.client.getAvailableSlots(
        clubId,
        courtId,
        moment(date, 'YYYY-MM-DD').toDate(),
        priority,
      );
      await this.cache.saveSlots(clubId, courtId, date, slots);
    } catch (error) {
      this.logger.warn(
        `Could not refresh slots for club ${clubId} court ${courtId} date ${date}: ${error}`,
      );
    }
  }
}
