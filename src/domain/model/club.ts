export interface Club {
  id: number;
  name: string;
  permalink?: string;
  logo?: string;
  logo_url?: string;
  background?: string;
  background_url?: string;
  location?: Record<string, unknown>;
  zone?: Record<string, unknown>;
  props?: Record<string, unknown>;
  attributes?: string[];
  openhours?: Record<string, unknown>[];
}
