import { fetchJson } from "../api";
import { getFeatureFlagTTL } from "../intervals";
import { storage, type CacheWrappedValue, type Fetching } from "../tools/storage";
import { getCacheAge } from "../tools/getCacheAge";
import { triggerPromise } from "../tools/triggerPromise";

type Flags = Record<string, {enabled: boolean}>;
const cache = storage.item<CacheWrappedValue<Flags> & Fetching>("feature-flag");
let pending: Promise<Flags> | undefined;

async function refresh(): Promise<Flags> {
  const reply = await fetchJson<{toggles?: {name: string; enabled: boolean}[]}>("feature/v2/frontend");
  if (!Array.isArray(reply?.toggles)) throw new Error("VpnCatalogInvalidResponse");
  const value: Flags = Object.create(null);
  for (const flag of reply.toggles) {
    if (typeof flag?.name === "string") value[flag.name] = {enabled: flag.enabled === true};
  }
  await cache.set({value, time: Date.now(), fetching: null});
  return value;
}

export async function getFeatureFlag(name: string) {
  const saved = await cache.getOnceNoLongerFetching();
  const ttl = getFeatureFlagTTL();
  const age = getCacheAge(saved);
  let flags = saved?.value;
  if (!flags || age > ttl / 2) {
    if (!pending) {
      const done = () => { pending = undefined; };
      pending = refresh();
      pending.then(done, done);
    }
    if (flags && age <= ttl) triggerPromise(pending);
    else flags = await pending.catch(() => flags);
  }
  return flags?.[name]?.enabled === true;
}
