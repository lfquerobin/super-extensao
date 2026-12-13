import type { Server } from "./Server";

export function isServerUp(node?: Server): boolean {
  if (!node || !(node.Status > 0)) return false;
  return ((node.ServicesDown ?? 0) & 3) === 0;
}
