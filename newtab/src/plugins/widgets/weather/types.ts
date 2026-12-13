import type { API } from "../../types";
export interface Coordinates {
  latitude?: number;
  longitude?: number;
}
export interface Data extends Coordinates {
  name?: string;
  showDetails: boolean;
  units: "auto" | "si" | "us";
}
export interface Reading {
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  timestamp: number;
  weatherCode: number;
}
export type Cache = { conditions: Reading[]; timestamp: number; place?: string };
export type Props = API<Data, Cache>;
export const defaults: Data = { units: "si", showDetails: false };
