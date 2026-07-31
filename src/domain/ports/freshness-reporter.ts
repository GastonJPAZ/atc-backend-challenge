export const FRESHNESS_REPORTER = 'FRESHNESS_REPORTER';

/**
 * Permite avisar que la respuesta que se está armando no es ideal.
 *
 * El dominio sabe cuándo tuvo que dejar afuera un club o una cancha, pero no
 * tiene por qué saber cómo se le comunica eso al que consulta (un header, un
 * campo, una métrica). Eso queda del lado de infraestructura.
 */
export interface FreshnessReporter {
  /** Se devolvieron datos del cache porque el origen no respondió. */
  reportStale(): void;
  /** Faltan clubes o canchas que no se pudieron resolver. */
  reportPartial(): void;
}
