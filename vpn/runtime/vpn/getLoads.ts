import { storage } from "../tools/storage";
import type { LogicalLoad } from "./Logical";
import { getCacheAge } from "../tools/getCacheAge";
import { fetchWithUserInfo } from "../account/fetchWithUserInfo";
import { extractLoadsAndStatuses } from "./extractLoadsAndStatuses";
import { getLoadsMaxAge } from "./getLoadsMaxAge";

type StatusCache = { time: number; binary?: string; value?: LogicalLoad[] };
const pending = new Map<string, Promise<{time: number; loads: LogicalLoad[]}>>();

// StatusID identifies a public status table, independent of account scoring.
export function getLoads(statusId: string) {
  const current = pending.get(statusId);
  if (current) return current;
  const task = readLoads(statusId).finally(() => pending.delete(statusId));
  pending.set(statusId, task);
  return task;
}

function encode(bytes: ArrayBuffer) {
  const data = new Uint8Array(bytes);
  let raw = "";
  for (let i = 0; i < data.length; i += 8192)
    raw += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(raw);
}

async function readLoads(statusId: string) {
  const key = "server-status-" + statusId;
  const cache = await storage.getItem<StatusCache>(key);
  if (cache && getCacheAge(cache) + 60_000 < await getLoadsMaxAge()) {
    if (Array.isArray(cache.value) && cache.value.length)
      return {time: cache.time, loads: cache.value};
    if (typeof cache.binary === "string") {
      try {
        const raw = atob(cache.binary);
        const data = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
        const loads = extractLoadsAndStatuses(data.buffer);
        if (loads.length) return {time: cache.time, loads};
      } catch { /* Replace an unreadable cache from the network. */ }
    }
  }
  const bytes = await fetchWithUserInfo<ArrayBuffer>("vpn/v2/status/" + encodeURIComponent(statusId) + "/binary");
  const loads = extractLoadsAndStatuses(bytes);
  if (!loads.length) throw new Error("VpnCatalogInvalidResponse");
  const time = Date.now();
  await storage.setItem(key, { time, binary: encode(bytes) });
  return { time, loads };
}
