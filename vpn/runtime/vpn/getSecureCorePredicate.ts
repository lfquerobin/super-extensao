import type { Logical } from "./Logical";
import { Feature } from "./Feature";

export function getSecureCorePredicate(tier: number, policy: {value: boolean}) {
  const secure = tier > 0 && policy.value;
  return (server: Logical) => Boolean(server.Features & Feature.SECURE_CORE) === secure;
}
