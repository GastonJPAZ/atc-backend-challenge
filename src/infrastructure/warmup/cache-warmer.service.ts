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
import { RequestContext } from '../context/request-context';

/**
 * Mantiene el cache lleno en segundo plano.
 *
 * El problema que resuelve: con el cache frío, una búsqueda cuesta 24 requests
 * y unos 4,5 segundos. Si además llegan varias búsquedas frías juntas, no
 * alcanza el presupuesto de la mock y algunas responden con datos parciales.
 *
 * La consigna acota el universo: solo se consultan fechas dentro de los
 * próximos 7 días. Eso lo vuelve finito y precalentable — para el dataset de
 * la mock son 154 combinaciones cancha/fecha.
 *
 * Va secuencial y marcado como tarea de fondo: el limitador de cuota le
 * reserva una porción del presupuesto y le da preferencia al tráfico real, así
 * que nunca le roba el turno a un usuario. Todo pasa por el cliente cacheado,
 * de modo que lo que ya está cacheado no genera request.
 */
@Injectable()
export class CacheWarmerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(CacheWarmerService.name);
  private readonly enabled: boolean;
  private readonly days: number;
  private readonly intervalMs: number;
  private readonly startDelayMs: number;
  private readonly paceMs: number;
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    private readonly context: RequestContext,
    config: ConfigService,
  ) {
    this.enabled = config.get<string>('WARMUP_ENABLED', 'true') !== 'false';
    this.days = config.get<number>('WARMUP_DAYS', 7);
    this.intervalMs = config.get<number>('WARMUP_INTERVAL_MS', 5 * 60_000);
    this.startDelayMs = config.get<number>('WARMUP_START_DELAY_MS', 5_000);

    // Pausa opcional entre requests. Ya no hace falta para proteger al
    // tráfico real (de eso se encarga la prioridad del limitador de cuota),
    // pero queda configurable por si se quiere suavizar todavía más.
    this.paceMs = config.get<number>('WARMUP_PACE_MS', 0);
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      this.logger.log('Precalentado deshabilitado');
      return;
    }

    // Un respiro antes de arrancar, para no pelearle la cuota a las primeras
    // requests reales apenas levanta la aplicación.
    this.timer = setTimeout(() => this.schedule(), this.startDelayMs);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  private schedule(): void {
    if (this.stopped) {
      return;
    }

    void this.warm().finally(() => {
      if (!this.stopped) {
        this.timer = setTimeout(() => this.schedule(), this.intervalMs);
      }
    });
  }

  /** Recorre todo el universo consultable y lo deja cacheado. */
  async warm(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;

    // Todo lo que salga de acá se marca como tarea de fondo: el limitador de
    // cuota le va a dar preferencia a las búsquedas de usuarios reales.
    await this.context.run('background', () => this.sweep());
  }

  private async sweep(): Promise<void> {
    const started = Date.now();
    let warmed = 0;

    try {
      const zones = await this.client.getZones();

      for (const zone of zones) {
        const clubs = await this.client.getClubs(zone.placeid);

        for (const club of clubs) {
          const courts = await this.client.getCourts(club.id);

          for (const court of courts) {
            for (const date of this.dates()) {
              if (this.stopped) {
                return;
              }
              const before = Date.now();
              await this.client.getAvailableSlots(club.id, court.id, date);
              warmed++;

              // Solo se frena si hubo que ir al origen: si ya estaba
              // cacheado, no consumió cuota y no hay nada que espaciar.
              if (Date.now() - before > 5) {
                await this.pause();
              }
            }
          }
        }
      }

      this.logger.log(
        `Precalentado listo: ${warmed} combinaciones cancha/fecha en ${
          Date.now() - started
        }ms`,
      );
    } catch (err) {
      // Que falle no es grave: es una tarea de fondo, y el próximo ciclo
      // reintenta. Lo importante es no tumbar la aplicación.
      this.logger.warn(
        `Precalentado interrumpido tras ${warmed} combinaciones: ${
          (err as Error).message
        }`,
      );
    } finally {
      this.running = false;
    }
  }

  private pause(): Promise<void> {
    if (this.paceMs <= 0) {
      return Promise.resolve();
    }
    // No se guarda el timer a propósito: el corte lo hace el chequeo de
    // `stopped` al inicio de cada vuelta, con una demora máxima de una pausa.
    return new Promise((resolve) => {
      setTimeout(resolve, this.paceMs);
    });
  }

  private dates(): Date[] {
    return Array.from({ length: this.days }, (_, i) =>
      moment().startOf('day').add(i, 'days').toDate(),
    );
  }
}
