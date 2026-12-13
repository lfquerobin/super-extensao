import type { Logical } from "./Logical";
import { isServerUp } from "./isServerUp";

export function calculateLogicalUp(node: Logical) {
  node._up = Boolean(node.Status && node.Status > 0 && node.Servers?.some(isServerUp));
}
