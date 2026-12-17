import { t } from "../../../locales/ui";
export type Provider = "unsplash" | "giphy";
export const providerKey = "superNewtab:imageProviders";
export class ProviderError extends Error {
  constructor(public code: "key" | "changed" | "http" | "response" | "empty" | "network" | "settings" | "image", public status?: number) {
    super("ImageProvider:" + code);
  }
}
export function errorMessage(error: unknown): string {
  if (!(error instanceof ProviderError)) return t("Unable to load this background. Try again.");
  switch (error.code) {
    case "key": return t("Enter an API key to load this background.");
    case "changed": return t("The key changed in another tab. Try again.");
    case "settings": return t("Unable to read or save the image provider settings.");
    case "http": return error.status === 401 ? t("The image provider rejected the API key.")
      : error.status === 403 ? t("The image provider denied access. Check the key permissions.")
      : error.status === 429 ? t("The image provider reached its request limit. Try again later.")
      : t("The image provider is temporarily unavailable.");
    case "empty": return t("No images found. Try another search.");
    case "response": return t("The image provider returned an invalid response.");
    default: return t("Unable to load this background. Check your connection and try again.");
  }
}
export async function storedKey(provider: Provider): Promise<string> {
  try {
    const values = (await browser.storage.local.get(providerKey))[providerKey] || {};
    return typeof values?.[provider] === "string" ? values[provider].trim() : "";
  } catch { throw new ProviderError("settings"); }
}
export async function readProviderKey(provider: Provider): Promise<string> {
  const local = await storedKey(provider);
  const builtIn = provider === "unsplash" ? UNSPLASH_API_KEY : GIPHY_API_KEY;
  const key = local || (typeof builtIn === "string" ? builtIn.trim() : "");
  if (!key || key === "undefined") throw new ProviderError("key");
  return key;
}
// One shared record, one origin-wide lock. Keep the local queue ordered even on failure.
type ProviderLocks = { request(name: string, write: () => Promise<void>): Promise<void> };
let providerWrites: Promise<void> = Promise.resolve();
export function saveProviderKey(provider: Provider, key: string, check?: { previous: string; signal: AbortSignal }): Promise<void> {
  const value = key.trim();
  const write = async () => {
    const values = (await browser.storage.local.get(providerKey))[providerKey] || {};
    if (check) {
      const current = typeof values[provider] === "string" ? values[provider].trim() : "";
      if (check.signal.aborted || (current !== check.previous && current !== value)) throw new ProviderError("changed");
    }
    await browser.storage.local.set({ [providerKey]: { ...values, [provider]: value } });
  };
  const pending = providerWrites.then(async () => {
    try {
      const locks = typeof navigator !== "undefined" && (navigator as Navigator & { locks?: ProviderLocks }).locks;
      if (locks) {
        await locks.request(providerKey, write);
        return;
      }
      // If Web Locks are unavailable, retry a lost update once using a fresh snapshot.
      await write();
      if (await storedKey(provider) !== value) {
        await write();
        if (await storedKey(provider) !== value) throw new ProviderError("settings");
      }
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("settings");
    }
  });
  providerWrites = pending.catch(() => {});
  return pending;
}
export function watchProviderKeys(callback: () => void): () => void {
  const changed = (changes: Record<string, unknown>, area: string) => { if (area === "local" && changes[providerKey]) callback(); };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
export async function request<T>(url: string | Request, decode: (response: Response) => Promise<T>, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, { credentials: "omit", ...options, signal: controller.signal });
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")
      throw new ProviderError("http", 429);
    if (!response.ok) throw new ProviderError("http", response.status);
    return await decode(response);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("network");
  } finally { clearTimeout(timer); }
}
export async function json(response: Response): Promise<any> {
  try { return await response.json(); } catch { throw new ProviderError("response"); }
}
export function httpsUrl(value: unknown): string {
  if (typeof value !== "string") throw new ProviderError("response");
  try { if (new URL(value).protocol === "https:") return value; } catch { /* invalid URL */ }
  throw new ProviderError("response");
}
