import { serverCatalog } from "./serverCatalog";
import { sortCatalog } from "../../engine/selection";
import { serverHealth } from "../../engine/health";
import { getLoads } from "./getLoads";
import { mergeLoadsIntoLogicals } from "./mergeLoadsIntoLogicals";
import type { Logical } from "./Logical";
import type { Coordinates } from "../tools/Coordinates";
import { triggerPromise } from "../tools/triggerPromise";
import type { BroadcastMessage } from "../tools/broadcastMessage";
import { fetchWithUserInfo } from "../account/fetchWithUserInfo";
import { getLogicalCheckUpRefreshInterval } from "../intervals";
import { logicalServers } from "./logicalServers";
import { isLogicalConnectable } from "./isLogicalConnectable";
import { calculateLogicalScoreAndUpStatus } from "./calculateLogicalScoreAndUpStatus";
import { calculateLogicalUp } from "./calculateLogicalUp";
import { useLogicalsV2 } from "./useLogicalsV2";

export type BroadcastLogicals = BroadcastMessage<"logicalUpdate", Logical[]>;
export const loadLoads = () => serverCatalog.get(true);
export const forgetLogicals = () => triggerPromise(serverCatalog.forget());

export async function getSortedLogicals() {
  const supported = (await serverCatalog.get()).filter(isLogicalConnectable);
  return sortCatalog(supported);
}

export async function getDisplayLogicals(force: boolean, onUnavailable?: () => void) {
  const {value:original,refresh} = await serverCatalog.forDisplay(force, onUnavailable);
  const value = original.filter(isLogicalConnectable);
  if (!refresh) return {value, refresh:undefined};
  return {value, async refresh() {
    const latest = await refresh();
    return original === latest ? value : latest.filter(isLogicalConnectable);
  }};
}

export function isLogicalUp(node:Logical, country:string, coordinates?: Partial<Coordinates>) {
  if (node._up === undefined) {
    if (node.StatusReference && node.ServerCapacity !== undefined)
      calculateLogicalScoreAndUpStatus(node, country, coordinates);
    else calculateLogicalUp(node);
  }
  return Boolean(node._up);
}

export async function shouldStayOnLogical(id: Logical["ID"], country:string, coords:Partial<Coordinates>) {
  const binary = await useLogicalsV2();
  const matches = (item:Logical) => String(item.ID) === String(id);
  if (binary) {
    const cached = await logicalServers.get();
    if (cached?.lastLoadUpdate && Date.now() - cached.lastLoadUpdate <= getLogicalCheckUpRefreshInterval()) {
      const node = cached.value.find(matches);
      if (node) return serverHealth(node) !== "down";
    }
  }
  const key = encodeURIComponent(id);
  const endpoint = binary ? "vpn/v2/logicals" : "vpn/v1/logicals";
  const response = await fetchWithUserInfo<{LogicalServers:Logical[]; StatusID?:string}>(
    endpoint + "?ID[]=" + key + "&IncludeID[]=" + key,
  );
  const nodes = response.LogicalServers;
  if (binary && response.StatusID) {
    const {loads} = await getLoads(response.StatusID);
    mergeLoadsIntoLogicals(nodes, loads, coords, country);
  }
  // Missing status records carry no evidence of an outage.
  return serverHealth(nodes.find(matches)) !== "down";
}
