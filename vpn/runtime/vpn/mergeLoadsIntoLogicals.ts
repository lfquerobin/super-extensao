import type { Logical, LogicalLoad } from "./Logical";
import type { Coordinates } from "../tools/Coordinates";
import { calculateLogicalScoreAndUpStatus } from "./calculateLogicalScoreAndUpStatus";

export function mergeLoadsIntoLogicals(
  servers: Logical[], statuses: LogicalLoad[], position: Partial<Coordinates>, country: string,
) {
  for (const server of servers) {
    const index = server.StatusReference?.Index;
    if (!Number.isInteger(index) || index < 0 || !statuses[index]) continue;
    const {Load, ServerCapacity, Enabled, Visible, AutoConnectable} = statuses[index];
    Object.assign(server, {Load, ServerCapacity, Enabled, Visible, AutoConnectable});
    calculateLogicalScoreAndUpStatus(server, country, position);
  }
}
