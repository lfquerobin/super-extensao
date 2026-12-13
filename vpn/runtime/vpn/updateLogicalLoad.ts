import { setJitterInterval } from "../tools/delay";
import { broadcastMessage } from "../tools/broadcastMessage";
import { handleError } from "../tools/failures";
import { loadLoads, type BroadcastLogicals } from "./getLogicals";
import { getLogicalLoadsRefreshInterval } from "../intervals";

export function updateLogicalLoad() {
  const period = getLogicalLoadsRefreshInterval();
  setJitterInterval(period, period / 5, () => {
    void loadLoads().then(servers => broadcastMessage<BroadcastLogicals>("logicalUpdate", servers)).catch(handleError);
  });
}
