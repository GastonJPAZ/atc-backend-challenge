export interface Zone {
  id: number;
  name: string;
  full_name: string;
  placeid: string;
  country?: {
    id: number;
    name: string;
    iso_code: string;
  };
  [key: string]: unknown;
}
