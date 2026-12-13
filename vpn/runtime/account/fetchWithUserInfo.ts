import { loadCachedUser } from "./user/loadCachedUser";
import { fetchWithNetZone } from "./getLocation";
import type { ResponseResult } from "../api";

export async function fetchWithUserInfo<T, D extends ResponseResult = ResponseResult>(
  url: string, init?: RequestInit, build?: (response: Response, data: D) => T,
): Promise<T> {
  const vpn = (await loadCachedUser())?.user?.VPN;
  if (!vpn || !Number.isFinite(vpn.MaxTier)) throw new Error("VpnSessionUnavailable");
  const headers = new Headers(init?.headers);
  headers.set("x-pm-max-tier", String(vpn.MaxTier));
  const groups = vpn.Groups;
  if (groups?.length === 1) headers.set("x-pm-single-group", groups[0]!);
  else if (groups) headers.set("x-pm-group-count", String(groups.length));
  return fetchWithNetZone<T,D>(url, { ...init, headers }, build);
}
