// Modelo del club tal como lo devuelve la API mock.

export interface Country {
  id: number;
  name: string;
  iso_code: string;
}

export interface Zone {
  id: number;
  name: string;
  full_name: string;
  placeid: string;
  country: Country;
}

export interface Location {
  name: string;
  city: string;
  lat: string;
  lng: string;
}

export interface ClubProps {
  sponsor: boolean;
  favorite: boolean;
  stars: string;
  payment: boolean;
}

// Horario de apertura por día de la semana.
export interface OpenHour {
  day_of_week: number;
  open_time: number;
  close_time: number;
  open: boolean;
}

export interface Club {
  id: number;
  permalink: string;
  name: string;
  logo: string;
  logo_url: string;
  background: string;
  background_url: string;
  location: Location;
  zone: Zone;
  props: ClubProps;
  attributes: string[];
  openhours: OpenHour[];
  _priority: number;
}
