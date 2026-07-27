import { Injectable } from '@nestjs/common';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { RequestPriority } from '../../domain/ports/request-priority';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';
import { RequestScheduler } from './request-scheduler';

@Injectable()
export class RateLimitedAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  constructor(
    private readonly http: HTTPAlquilaTuCanchaClient,
    private readonly scheduler: RequestScheduler,
  ) {}

  getZones(priority = RequestPriority.BACKGROUND): Promise<Zone[]> {
    return this.scheduler.schedule('zones', priority, () =>
      this.http.getZones(),
    );
  }

  getClubs(placeId: string, priority = RequestPriority.USER): Promise<Club[]> {
    return this.scheduler.schedule(`clubs:${placeId}`, priority, () =>
      this.http.getClubs(placeId),
    );
  }

  getClub(clubId: number, priority = RequestPriority.EVENT): Promise<Club> {
    return this.scheduler.schedule(`club:${clubId}`, priority, () =>
      this.http.getClub(clubId),
    );
  }

  getCourts(clubId: number, priority = RequestPriority.USER): Promise<Court[]> {
    return this.scheduler.schedule(`courts:${clubId}`, priority, () =>
      this.http.getCourts(clubId),
    );
  }

  getCourt(
    clubId: number,
    courtId: number,
    priority = RequestPriority.EVENT,
  ): Promise<Court> {
    return this.scheduler.schedule(`court:${clubId}:${courtId}`, priority, () =>
      this.http.getCourt(clubId, courtId),
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    priority = RequestPriority.USER,
  ): Promise<Slot[]> {
    const day = moment(date).format('YYYY-MM-DD');
    return this.scheduler.schedule(
      `slots:${clubId}:${courtId}:${day}`,
      priority,
      () => this.http.getAvailableSlots(clubId, courtId, date),
    );
  }
}
