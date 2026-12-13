import { nativeStorage } from "./nativeStorage";
import { delay } from "./delay";

export enum Storage {
  LOCAL = "local",
  SESSION = "session",
  MANAGED = "managed",
}
export const sessionDataStorageType = Storage.LOCAL;
export type Timed<T> = T & { time: number };
export type AccountSnapshot<T> = Partial<Timed<{ user: T }>> & { owner?: string };
export type CacheWrappedValue<T> = Timed<{ value: T }>;
export type Fetching = { fetching: number | null };
export type CacheItem<T extends object> = ReturnType<typeof item<T>>;

const queues = new Map<string, Promise<void>>();
const nameOf = (key: string) => "superVpn:" + key;

// All handles for a preference share the read/modify/write sequence in this context.
function enqueue(key: string, area: Storage, run: () => Promise<void>) {
  const id = area + ":" + key;
  const task = (queues.get(id) || Promise.resolve()).then(run);
  const release = () => { if (queues.get(id) === tail) queues.delete(id); };
  const tail = task.then(release, release);
  queues.set(id, tail);
  return task;
}

async function getItem<T extends object>(key: string, fallback?: T, area = Storage.LOCAL): Promise<T | undefined> {
  const name = nameOf(key);
  const result = await nativeStorage.get<Record<string,T>>(area, name);
  if (Object.prototype.hasOwnProperty.call(result, name)) return result[name];
  if (area === Storage.MANAGED && key === "config") {
    const policy = await nativeStorage.get<Record<string,T>>(area, "bex-config");
    return policy["bex-config"] ?? fallback;
  }
  if (area !== Storage.LOCAL || !chrome.storage.session) return fallback;
  const legacy = await nativeStorage.get<Record<string,T>>("session", name);
  return legacy[name] ?? fallback;
}

async function erase(key: string, area: Storage) {
  // Removing local data must not expose a stale session copy.
  if (area === Storage.LOCAL && chrome.storage.session)
    await nativeStorage.remove("session", nameOf(key));
  await nativeStorage.remove(area, nameOf(key));
}

function setItem(key: string, value: object, area = Storage.LOCAL) {
  return enqueue(key, area, () => nativeStorage.set(area, { [nameOf(key)]: value }));
}

function removeItem(key: string, area = Storage.LOCAL) {
  return enqueue(key, area, () => erase(key, area));
}

function item<T extends object>(key: string, area = Storage.LOCAL, field = "value") {
  async function get(fallback?: T, wait = 0): Promise<T | undefined> {
    const until = Date.now() + Math.min(5000, wait);
    let record = await getItem<T>(key, fallback, area);
    while (Date.now() < until) {
      const start = (record as Partial<Fetching>)?.fetching;
      if (!start || Date.now() - start >= 5000) break;
      await delay(200);
      record = await getItem<T>(key, fallback, area);
    }
    return record;
  }
  return {
    key, get,
    getOnceNoLongerFetching: (wait = 5000, fallback?: T) => get(fallback, wait),
    async load(fallback?: T): Promise<Partial<T>> {
      return (await get(fallback)) ?? {};
    },
    set: (value: T) => setItem(key, value, area),
    setValue: (value: unknown, extra: object = {}) =>
      setItem(key, { time: Date.now(), [field]: value, ...extra }, area),
    remove: () => removeItem(key, area),
    transactionValue<V>(change: (old: V) => V | undefined, fallback: V) {
      return enqueue(key, area, async () => {
        const record = await getItem<Record<string, V>>(key, undefined, area);
        const value = change(record?.[field] ?? fallback);
        if (value === undefined) return erase(key, area);
        await nativeStorage.set(area, { [nameOf(key)]: { ...record, time: Date.now(), [field]: value } });
      });
    },
  };
}

export const storage = {
  item, getItem, setItem, removeItem,
  selfItem: <T extends object>(key: string, area = Storage.LOCAL) => item<T>(key, area, key),
};
