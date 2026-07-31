import { Slot } from './slot';

// Agregado por Iván Bazán: tipos anidados de la cancha, derivados de la forma real de mock/data/*.json
export interface CourtAttributes {
  floor: string;
  light: boolean;
  roofed: boolean;
  beelup: boolean;
}

export interface SportPivot {
  court_id: number;
  sport_id: number;
  enabled: number;
}

export interface Sport {
  id: number;
  parent_id: number | null;
  name: string;
  players_max: number;
  order: number;
  default_duration: number;
  divisible_duration: number;
  icon: string;
  pivot: SportPivot;
}

// Agregado por Iván Bazán: reemplaza el `// TODO: fill` con el contrato completo de GET /clubs/:id/courts
export interface Court {
  id: number;
  name: string;
  attributes: CourtAttributes;
  sports: Sport[];
  // Agregado por Iván Bazán: opcional porque GET /clubs/:id/courts omite `available` (mock/server.js:91); lo completa el handler
  available?: Slot[];
}
