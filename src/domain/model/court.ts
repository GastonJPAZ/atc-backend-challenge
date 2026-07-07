export interface Court {
  id: number;
  name?: string;
  attributes?: {
    floor?: string;
    light?: boolean;
    roofed?: boolean;
    [key: string]: unknown;
  };
  sports?: unknown[];
  [key: string]: unknown;
}
