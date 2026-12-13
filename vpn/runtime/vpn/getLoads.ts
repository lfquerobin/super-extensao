import { storage, type CacheWrappedValue } from "../tools/storage";
import type { LogicalLoad } from "./Logical";
import { getCacheAge } from "../tools/getCacheAge";
import { fetchWithUserInfo } from "../account/fetchWithUserInfo";
import { extractLoadsAndStatuses } from "./extractLoadsAndStatuses";
import { getLoadsMaxAge } from "./getLoadsMaxAge";

export async function getLoads(statusId: string) {
  const key = "server-status-" + statusId;
  const cache = await storage.getItem<CacheWrappedValue<LogicalLoad[]>>(key);
  if (cache?.value?.length && getCacheAge(cache) + 60_000 < await getLoadsMaxAge())
    return {time: cache.time, loads: cache.value};
  const bytes = await fetchWithUserInfo<ArrayBuffer>("vpn/v2/status/" + encodeURIComponent(statusId) + "/binary");
  const loads = extractLoadsAndStatuses(bytes);
  if (!loads.length) throw new Error("VpnCatalogInvalidResponse");
  const time = Date.now();
  await storage.setItem(key, { time, value: loads });
  return { time, loads };
}
