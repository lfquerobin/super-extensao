import { canAccessServer } from "../../engine/account";
import type { User } from "../account/user/User";
import type { Logical } from "./Logical";

export function assertServerAccess(account:User | undefined, node:Logical) {
  if (canAccessServer(account,node.Tier)) return;
  throw new Error("Server not available with this Proton VPN subscription.");
}
