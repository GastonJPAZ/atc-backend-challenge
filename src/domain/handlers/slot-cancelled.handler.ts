import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

const TTL_24H_MS = 24 * 60 * 60 * 1000;

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotCancelledHandler.name);

  constructor(
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private atcClient: AlquilaTuCanchaClient,
  ) {}

  async handle(event: SlotAvailableEvent) {
    const date = new Date(event.slot.datetime);
    const dateStr = moment(date).format('YYYY-MM-DD');
    await this.cache.delete(`slots:${event.clubId}:${event.courtId}:${dateStr}`);
    this.refreshSlots(event.clubId, event.courtId, date, dateStr);
  }

  private refreshSlots(
    clubId: number,
    courtId: number,
    date: Date,
    dateStr: string,
  ): void {
    this.atcClient
      .getAvailableSlots(clubId, courtId, date)
      .then((slots) =>
        this.cache.set(`slots:${clubId}:${courtId}:${dateStr}`, slots, TTL_24H_MS),
      )
      .catch((err) =>
        this.logger.warn(
          `proactive refresh failed clubId=${clubId} courtId=${courtId}`,
          err,
        ),
      );
  }
}
