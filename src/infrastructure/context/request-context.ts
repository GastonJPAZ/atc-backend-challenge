import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';

import { FreshnessReporter } from '../../domain/ports/freshness-reporter';

export type Priority = 'user' | 'background';

export interface RequestState {
  priority: Priority;
  stale: boolean;
  partial: boolean;
}

/**
 * Contexto que viaja con cada operación, sin tener que pasarlo de parámetro en
 * parámetro por todas las capas.
 *
 * Sirve para dos cosas:
 *
 *  1. **Prioridad**: distinguir lo que pidió un usuario de lo que hace el
 *     precalentado en segundo plano, para que el limitador de cuota le dé
 *     preferencia al tráfico real.
 *  2. **Frescura**: registrar si la respuesta salió del cache viejo o quedó
 *     incompleta, para poder avisárselo a quien consulta.
 *
 * Se usa `AsyncLocalStorage` (nativo de Node) en vez de un provider
 * request-scoped de Nest, porque el precalentado no nace de un request HTTP y
 * igual necesita marcarse como tarea de fondo.
 * https://nodejs.org/api/async_context.html
 */
@Injectable()
export class RequestContext implements FreshnessReporter {
  private readonly storage = new AsyncLocalStorage<RequestState>();

  /** Corre `fn` dentro de un contexto nuevo y devuelve el estado final. */
  async run<T>(
    priority: Priority,
    fn: () => Promise<T>,
  ): Promise<{ result: T; state: RequestState }> {
    const state: RequestState = { priority, stale: false, partial: false };
    const result = await this.storage.run(state, fn);
    return { result, state };
  }

  /** Fuera de un contexto se asume tráfico de usuario: mejor no despriorizar. */
  get priority(): Priority {
    return this.storage.getStore()?.priority ?? 'user';
  }

  reportStale(): void {
    const state = this.storage.getStore();
    if (state) {
      state.stale = true;
    }
  }

  reportPartial(): void {
    const state = this.storage.getStore();
    if (state) {
      state.partial = true;
    }
  }
}
