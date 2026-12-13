import { storage } from "./storage";
import { triggerPromise } from "./triggerPromise";

type Window = {increment:number; expiration:number; forget:number};
const keyFor = (action:string) => "backoff-" + action;
const pending = new Map<string, Promise<void>>();

async function active(key:string) {
  const record = await storage.getItem<Window>(key);
  if (record && record.forget >= Date.now()) return record;
  if (record) await storage.removeItem(key);
  return undefined;
}

export async function isSuspended(action:string) {
  const key = keyFor(action);
  await pending.get(key);
  const record = await active(key);
  return !!record && record.expiration >= Date.now();
}

export function suspend(action:string, delay = 5000) {
  const key = keyFor(action);
  const update = async () => {
    const saved = await active(key);
    const increment = (saved?.increment ?? 0) + 1;
    const base = delay / 1000;
    const seconds = base ** ((increment + 1) / 2);
    const memory = seconds * Math.sqrt(base);
    const now = Date.now();
    await storage.setItem(key, {
      increment,
      expiration: now + Math.min(seconds, 300) * 1000,
      forget: now + 20000 + Math.min(600, Math.max(15, memory)) * 1000,
    });
  };
  const tail = (pending.get(key) ?? Promise.resolve()).then(update,update);
  pending.set(key,tail);
  const release = () => { if (pending.get(key) === tail) pending.delete(key); };
  tail.then(release,release);
  triggerPromise(tail);
}
