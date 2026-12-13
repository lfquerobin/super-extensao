import type { Logical } from "./Logical";
import { Feature } from "./Feature";
import { torEnabled } from "../config";

export function isLogicalConnectable(server: Logical) {
  const unsupported = Feature.RESTRICTED | (torEnabled ? 0 : Feature.TOR);
  return server.Tier <= 2 && !(server.Features & unsupported);
}
