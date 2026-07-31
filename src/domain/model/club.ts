import { Court } from './court';

// Agregado por Iván Bazán: tipos anidados del club, derivados de la forma real de mock/data/*.json
export interface ClubLocation {
  name: string;
  city: string;
  lat: string;
  lng: string;
}

export interface ClubCountry {
  id: number;
  name: string;
  iso_code: string;
}

export interface ClubZone {
  id: number;
  name: string;
  full_name: string;
  placeid: string;
  country: ClubCountry;
}

export interface ClubProps {
  sponsor: boolean;
  favorite: boolean;
  stars: string;
  payment: boolean;
}

// Agregado por Iván Bazán: horario de apertura por día de la semana; su cambio sí afecta disponibilidad
export interface ClubOpenHours {
  day_of_week: number;
  open_time: number;
  close_time: number;
  open: boolean;
}

// Agregado por Iván Bazán: reemplaza el `// TODO: fill` con el contrato completo de GET /clubs
export interface Club {
  id: number;
  permalink: string;
  name: string;
  logo: string;
  logo_url: string;
  background: string;
  background_url: string;
  location: ClubLocation;
  zone: ClubZone;
  props: ClubProps;
  attributes: string[];
  openhours: ClubOpenHours[];
  _priority: number;
  // Agregado por Iván Bazán: opcional porque GET /clubs omite `courts` (mock/server.js:49); lo completa el handler
  courts?: Court[];
}
