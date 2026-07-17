export interface Court {
  id: number;
  name: string;
  attributes?: Record<string, unknown>;
  sports?: Record<string, unknown>[];
}
