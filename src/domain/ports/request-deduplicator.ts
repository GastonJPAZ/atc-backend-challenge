export const REQUEST_DEDUPLICATOR = 'REQUEST_DEDUPLICATOR';

export interface RequestDeduplicator {
  deduplicate<T>(key: string, fn: () => Promise<T>): Promise<T>;
}
