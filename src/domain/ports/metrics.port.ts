export const METRICS_PORT = 'METRICS_PORT';

export type CacheLookupResult = 'fresh' | 'stale' | 'miss';

export interface MetricsPort {
  recordCacheLookup(resource: string, result: CacheLookupResult): void;
}
