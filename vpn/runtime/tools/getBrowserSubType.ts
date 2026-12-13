import { storage, type CacheWrappedValue } from "./storage";

const cache = storage.item<CacheWrappedValue<string>>("browser-type");
export async function getBrowserSubType(): Promise<string> {
  const agent = globalThis.navigator;
  const detected = agent?.userAgent?.includes("OculusBrowser") ? "Oculus"
    : agent && "brave" in agent ? "brave"
    : "vivaldi" in globalThis ? "vivaldi" : "";
  if (detected) {
    await cache.setValue(detected);
    return detected;
  }
  const previous = (await cache.get())?.value;
  return previous && ["Oculus", "brave", "vivaldi"].includes(previous) ? previous : "";
}
