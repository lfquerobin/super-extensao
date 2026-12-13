import { getCountriesForTimezone } from "countries-and-timezones";
import { fetchJson, type ResponseResult } from "../api";
import type { IpLocation } from "./IpLocation";
import { storage, type Timed } from "../tools/storage";
import { isSuspended, suspend } from "../tools/exponentialBackoff";
import { RefreshTokenError } from "./RefreshTokenError";
import { getLocationRefreshInterval } from "../intervals";
import { guessCountryFromLocale } from "../tools/locale";
import { delay } from "../tools/delay";
import { getCacheAge } from "../tools/getCacheAge";

const locationCache = storage.item<Timed<{location: IpLocation}>>("location");
const lease = storage.item<{time: number}>("location-fetching");
let pending: Promise<IpLocation | undefined> | undefined;

async function refreshLocation() {
  const ttl = getLocationRefreshInterval();
  const saved = await locationCache.get();
  if (getCacheAge(saved) < ttl || await isSuspended("location")) return saved?.location;
  // A second extension context may already be refreshing. A suspended worker
  // cannot hold the lease indefinitely.
  for (let attempt = 0; attempt < 10 && getCacheAge(await lease.get()) < 2000; attempt++) {
    await delay(200);
    const recent = await locationCache.get();
    if (getCacheAge(recent) < ttl) return recent?.location;
  }
  await lease.set({time: Date.now()});
  try {
    let result: IpLocation | undefined;
    try {
      result = await fetchJson<IpLocation>("vpn/v1/location");
    } catch (error) {
      if (error instanceof RefreshTokenError) throw error;
      suspend("location");
      return saved?.location;
    }
    if (!result?.Country) return saved?.location;
    await locationCache.set({time: Date.now(), location: result});
    return result;
  } finally {
    await lease.remove();
  }
}

export function getLocation() {
  if (!pending) {
    const clear = () => { pending = undefined; };
    pending = refreshLocation();
    pending.then(clear, clear);
  }
  return pending;
}

function deviceCountry() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const id = getCountriesForTimezone(zone)?.[0]?.id;
    if (id) return id;
  } catch {
    // Not every browser reports an IANA zone.
  }
  return guessCountryFromLocale() || "XX";
}

export async function getCountryAndCoordinates() {
  const info = await getLocation();
  return {
    coordinates: { Latitude: info?.Lat, Longitude: info?.Long },
    country: info?.Country || deviceCountry(),
  };
}

export async function fetchWithNetZone<T, D extends ResponseResult = ResponseResult>(
  url: string, init?: RequestInit, build?: (response: Response, data: D) => T,
): Promise<T> {
  const location = await getLocation();
  const headers = new Headers(init?.headers);
  if (location?.IP) {
    headers.set("x-pm-netzone", location.IP.replace(/\.\d+$/, ".0"));
    headers.set("x-pm-country", location.Country);
  }
  return fetchJson<T,D>(url, {...init, headers}, undefined, build);
}
