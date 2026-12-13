import { bestCandidate, randomCandidate } from "../../engine/selection";
import type { Logical } from "./Logical";
import type { UserContext } from "../account/user/UserContext";
import { isLogicalUp } from "./getLogicals";
import { vpnText } from "../tools/translate";

function select(mode:"random" | "best") {
  return (servers: Logical[], context: UserContext): Logical => {
    const choose = mode === "random" ? randomCandidate : bestCandidate;
    const result = choose(servers, context.tier, item => isLogicalUp(item, context.country, context.location));
    if (!result) throw new Error(vpnText("noServer"));
    return result;
  };
}

export const requireBestLogical = select("best");
export const requireRandomLogical = select("random");
