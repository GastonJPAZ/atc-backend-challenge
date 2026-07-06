// Modelo de la cancha tal como lo devuelve la API mock.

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

export interface Court {
  id: number;
  name: string;
  attributes: CourtAttributes;
  sports: Sport[];
}
