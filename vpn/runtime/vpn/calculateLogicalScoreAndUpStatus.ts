import type { Coordinates } from "../tools/Coordinates";
import type { Logical } from "./Logical";
import { calculateScore } from "./calculateScore";

export function calculateLogicalScoreAndUpStatus(server: Logical, country: string, position?: Partial<Coordinates>) {
  const { Visible, Enabled, ServerCapacity, StatusReference, ExitCountry, EntryLocation, ExitLocation } = server;
  server._up = !!Enabled && !!Visible;
  if (!position || ServerCapacity === undefined || !StatusReference) return;
  server.Score = calculateScore(!!Visible, !!Enabled, ServerCapacity, StatusReference.Cost,
    StatusReference.Penalty, ExitCountry, EntryLocation, ExitLocation, position, country);
}
