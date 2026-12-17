const settingsKey = "bookmarkMap:spotify";
const grantKey = "bookmarkMap:spotifyGrant";
const scopes = "user-read-playback-state user-modify-playback-state";
const accounts = "https://accounts.spotify.com";
const api = "https://api.spotify.com/v1/me/player";
const privateRequest = { redirect: "error", cache: "no-store", credentials: "omit" } as const;

type Config = { enabled: boolean; albumBackground: boolean; clientId: string; session: string; requiresLogin?: boolean };
type Grant = { access: string; refresh: string; expires: number; session: string };
type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number };
type StorageChanges = Record<string, unknown>;
type Chrome = {
  identity: {
    getRedirectURL(path: string): string;
    launchWebAuthFlow(options: { url: string; interactive: true }): Promise<string | undefined>;
  };
  storage: {
    local: {
      get(keys: string[]): Promise<Record<string, unknown>>;
      set(values: Record<string, unknown>): Promise<void>;
      remove(keys: string): Promise<void>;
    };
    onChanged: {
      addListener(listener: (changes: StorageChanges, area: string) => void): void;
      removeListener(listener: (changes: StorageChanges, area: string) => void): void;
    };
  };
};
const chromeApi = () => (globalThis as typeof globalThis & { chrome?: Chrome }).chrome;
const defaultConfig: Config = { enabled: false, albumBackground: false, clientId: "", session: "" };
type LockManager = { request<T>(name: string, callback: () => Promise<T>): Promise<T> };
const lock = <T>(action: () => Promise<T>) =>
  (navigator as Navigator & { locks: LockManager }).locks.request(settingsKey, action);

export type SpotifySettings = Config & { connected: boolean };
export const validSpotifyClient = (value: string) => /^[a-f\d]{32}$/i.test(value);
export const spotifyRedirect = () => chromeApi()?.identity?.getRedirectURL("spotify") || "";

export class SpotifyError extends Error {
  constructor(public readonly kind: "auth" | "device" | "permission" | "rate" | "quota" | "network", public readonly retryAt = 0) {
    super(kind);
  }
}

async function read() {
  const storage = chromeApi()?.storage?.local;
  const values = storage ? await storage.get([settingsKey, grantKey]) : {};
  const config = { ...defaultConfig, ...(values[settingsKey] as Partial<Config> | undefined) };
  const grant = values[grantKey] as Grant | undefined;
  return { config, grant: !config.requiresLogin && grant?.session === config.session ? grant : undefined };
}

export async function readSpotifySettings(): Promise<SpotifySettings> {
  const { config, grant } = await read();
  return { enabled: config.enabled, albumBackground: config.albumBackground, clientId: config.clientId, session: config.session, connected: Boolean(grant), requiresLogin: config.requiresLogin === true };
}

export function watchSpotifySettings(listener: () => void) {
  const changes = chromeApi()?.storage?.onChanged;
  const changed = (items: StorageChanges, area: string) => {
    if (area === "local" && (settingsKey in items || grantKey in items)) listener();
  };
  changes?.addListener(changed);
  return () => changes?.removeListener(changed);
}

// This cache lives on the extension origin, separate from chrome.storage.
function clearSpotifyPreview() {
  const key = "bm.spotify.preview.v1";
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(key + ".image.url");
    localStorage.removeItem(key + ".image");
  } catch { /* Storage can be disabled. Authorization must still be revoked. */ }
}

export function saveSpotifySetting(patch: Partial<Pick<Config, "enabled" | "albumBackground" | "clientId">>) {
  return lock(async () => {
    const { config } = await read();
    const next = { ...config, ...patch };
    if (next.clientId && !validSpotifyClient(next.clientId)) throw new SpotifyError("auth");
    const storage = chromeApi()!.storage.local;
    if (next.clientId !== config.clientId) {
      next.session = crypto.randomUUID();
      delete next.requiresLogin;
      await storage.set({ [settingsKey]: next });
      clearSpotifyPreview();
      await storage.remove(grantKey);
    } else {
      await storage.set({ [settingsKey]: next });
    }
  });
}

export function disconnectSpotify() {
  return lock(async () => {
    const { config } = await read();
    const storage = chromeApi()!.storage.local;
    await storage.set({ [settingsKey]: { ...config, session: crypto.randomUUID(), requiresLogin: false } });
    clearSpotifyPreview();
    await storage.remove(grantKey);
  });
}

// Called under the same lock as sign-in and settings writes. All open tabs
// can distinguish a rejected grant from an intentional disconnect.
async function expireGrant(config: Config) {
  const storage = chromeApi()!.storage.local;
  await storage.set({ [settingsKey]: { ...config, requiresLogin: true } });
  clearSpotifyPreview();
  await storage.remove(grantKey);
}

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
let cooldown = 0;

const cooldownKey = "bm.spotify.retryAt";
function sharedDeadline() {
  try {
    const shared = Number(localStorage.getItem(cooldownKey));
    if (Number.isFinite(shared)) cooldown = Math.max(cooldown, shared);
  } catch { /* Use the in-memory deadline if storage is unavailable. */ }
}

function checkCooldown() {
  sharedDeadline();
  if (Date.now() < cooldown) throw new SpotifyError("rate", cooldown);
}

async function rateLimited(response: Response) {
  sharedDeadline();
  const delay = Number(response.headers.get("Retry-After"));
  const seconds = Number.isFinite(delay) && delay > 0 ? delay : 30;
  const retryAt = Date.now() + Math.max(seconds, 1) * 1000;
  cooldown = Math.max(cooldown, retryAt);
  try { localStorage.setItem(cooldownKey, String(cooldown)); } catch { /* In-memory fallback. */ }
  const body = await response.json().catch(() => null);
  return new SpotifyError((body?.reason ?? body?.error?.reason) === "QUOTA_EXCEEDED" ? "quota" : "rate", cooldown);
}

async function exchange(params: URLSearchParams, signal?: AbortSignal, previous?: Grant) {
  checkCooldown();
  const response = await fetch(accounts + "/api/token", {
    ...privateRequest, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params, signal,
  });
  if (response.status === 429) throw await rateLimited(response);
  if (response.status === 400 || response.status === 401) throw new SpotifyError("auth");
  if (!response.ok) throw new SpotifyError("network");
  const result: TokenResponse = await response.json();
  const refresh = result.refresh_token || previous?.refresh;
  if (typeof result.access_token !== "string" || !result.access_token || typeof refresh !== "string" || !refresh
    || typeof result.expires_in !== "number" || !Number.isSafeInteger(result.expires_in) || result.expires_in <= 0)
    throw new SpotifyError("network");
  return { access: result.access_token, refresh, expires: Date.now() + result.expires_in * 1000 };
}

export async function connectSpotify(expectedSession?: string) {
  checkCooldown();
  const { config } = await read();
  if (expectedSession !== undefined && config.session !== expectedSession) throw new SpotifyError("auth");
  const redirect = spotifyRedirect();
  if (!validSpotifyClient(config.clientId) || !redirect) throw new SpotifyError("auth");
  const verifier = random(), state = random();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    client_id: config.clientId, response_type: "code", redirect_uri: redirect, scope: scopes,
    state, code_challenge_method: "S256", code_challenge: base64Url(new Uint8Array(digest)),
  });
  const callback = await chromeApi()!.identity.launchWebAuthFlow({ url: accounts + "/authorize?" + query, interactive: true });
  const returned = callback && new URL(callback);
  const expected = new URL(redirect);
  if (!returned || returned.origin !== expected.origin || returned.pathname !== expected.pathname ||
      returned.searchParams.has("error") || returned.searchParams.getAll("code").length !== 1 ||
      returned.searchParams.getAll("state").length !== 1 || returned.searchParams.get("state") !== state) throw new SpotifyError("auth");
  const code = returned.searchParams.get("code");
  if (!code) throw new SpotifyError("auth");
  const token = await exchange(new URLSearchParams({
    grant_type: "authorization_code", client_id: config.clientId, redirect_uri: redirect, code, code_verifier: verifier,
  }));
  await lock(async () => {
    const latest = (await read()).config;
    if (latest.session !== config.session || latest.clientId !== config.clientId) throw new SpotifyError("auth");
    const session = crypto.randomUUID();
    await chromeApi()!.storage.local.set({
      [settingsKey]: { ...latest, session, requiresLogin: false },
      [grantKey]: { ...token, session },
    });
  });
}

async function access(signal: AbortSignal, session: string, command: boolean, rejectedToken?: string) {
  return lock(async () => {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const { config, grant } = await read();
    if ((!config.enabled && (command || !config.albumBackground)) || config.session !== session || !grant) throw new SpotifyError("auth");
    if (grant.expires > Date.now() + 30000 && grant.access !== rejectedToken) return grant.access;
    try {
      const token = await exchange(new URLSearchParams({
        grant_type: "refresh_token", refresh_token: grant.refresh, client_id: config.clientId,
      }), signal, grant);
      await chromeApi()!.storage.local.set({ [grantKey]: { ...token, session } });
      return token.access;
    } catch (error) {
      if (error instanceof SpotifyError && error.kind === "auth") {
        await expireGrant(config);
      }
      throw error;
    }
  });
}

export type SpotifyCommand = "pause" | "play" | "next" | "previous";
async function request(signal: AbortSignal, session: string, command?: SpotifyCommand) {
  checkCooldown();
  const method = !command ? "GET" : command === "play" || command === "pause" ? "PUT" : "POST";
  const url = command ? api + "/" + command : api;
  const send = (token: string) => {
    checkCooldown();
    return fetch(url, { ...privateRequest, method, headers: { Authorization: "Bearer " + token }, signal });
  };
  let token = await access(signal, session, Boolean(command));
  let response = await send(token);
  if (response.status === 401) {
    token = await access(signal, session, Boolean(command), token);
    response = await send(token);
  }
  if (response.status === 429) throw await rateLimited(response);
  if (response.status === 404) throw new SpotifyError("device");
  if (response.status === 403) throw new SpotifyError("permission");
  if (response.status === 401) {
    await lock(async () => {
      const { config, grant } = await read();
      // A different tab may already have renewed the grant or switched accounts.
      if (grant?.session !== session || grant.access !== token) return;
      await expireGrant(config);
    });
    throw new SpotifyError("auth");
  }
  if (!response.ok) throw new SpotifyError("network");
  return response;
}

export type SpotifyTrack = {
  title: string; artists: string; cover?: string; artwork?: string; url: string;
  duration: number; progress: number; playing: boolean; sampledAt: number;
};
function httpsUrl(value: unknown, host: string) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === host && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
function albumImages(images: unknown) {
  if (!Array.isArray(images)) return {};
  const candidates = images.flatMap(image => {
    const url = httpsUrl(image?.url, "i.scdn.co");
    if (!url) return [];
    const size = Number.isFinite(image.width) && Number.isFinite(image.height)
      ? Math.max(0, Math.min(image.width, image.height)) : 0;
    return [{ url, size }];
  }).sort((a, b) => b.size - a.size);
  const largest = candidates[0];
  const cover = candidates.reduce((best, candidate) =>
    candidate.size >= 88 && candidate.size < best.size ? candidate : best, largest);
  return { cover: cover?.url, artwork: largest?.url };
}
export async function spotifyPlayback(signal: AbortSignal, session: string): Promise<SpotifyTrack | null> {
  const response = await request(signal, session);
  if (response.status === 204) return null;
  const data = await response.json();
  const item = data?.item;
  if (item?.type && item.type !== "track") return null;
  if (!item && data?.is_playing === false) return null;
  if (item?.type !== "track" || typeof item.name !== "string" || !Number.isFinite(item.duration_ms)
    || item.duration_ms <= 0) throw new SpotifyError("network");
  const url = httpsUrl(item.external_urls?.spotify, "open.spotify.com");
  if (!url) return null;
  return {
    title: item.name,
    artists: Array.isArray(item.artists) ? item.artists.map((artist: { name?: unknown }) => artist?.name)
      .filter((name: unknown) => typeof name === "string").join(", ") : "",
    ...albumImages(item.album?.images),
    url,
    duration: item.duration_ms,
    progress: Number.isFinite(data.progress_ms) ? Math.max(0, Math.min(item.duration_ms, data.progress_ms)) : 0,
    playing: data.is_playing === true,
    sampledAt: Date.now(),
  };
}
export const spotifyCommand = (command: SpotifyCommand, signal: AbortSignal, session: string) =>
  request(signal, session, command);
