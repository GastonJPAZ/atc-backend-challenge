import { Zone } from './zone';

export interface OpenHours {
  day_of_week: number;
  open_time: number;
  close_time: number;
  open: boolean;
}

export interface Club {
  id: number;
  permalink?: string;
  name?: string;
  logo?: string;
  logo_url?: string;
  background?: string;
  background_url?: string;
  location?: {
    name: string;
    city: string;
    lat: string;
    lng: string;
  };
  zone?: Zone;
  props?: Record<string, unknown>;
  attributes?: string[];
  openhours?: OpenHours[];
  [key: string]: unknown;
}
