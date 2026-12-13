import type { Candidate } from "../../engine/selection";
import type { Coordinates } from "../tools/Coordinates";
import type { Server } from "./Server";

export type LogicalLoad = {
  Load: number;
  ServerCapacity: number;
  Enabled: boolean;
  AutoConnectable: boolean;
  Visible: boolean;
};

export type Logical = Omit<Candidate, "Servers"> & Partial<LogicalLoad> & {
  Servers?: Server[];
  EntryLocation: Coordinates;
  ExitLocation: Coordinates;
  StatusReference: {Index:number; Cost:number; Penalty:number};
  Translations?: {City?:string|null};
  _up?: boolean;
};
