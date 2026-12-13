import { fetchWithUserInfo } from "../account/fetchWithUserInfo";
import { getCountryAndCoordinates } from "../account/getLocation";
import { calculateLogicalUp } from "./calculateLogicalUp";
import { getLoads } from "./getLoads";
import { mergeLoadsIntoLogicals } from "./mergeLoadsIntoLogicals";
import type { Logical } from "./Logical";
import type { LogicalServersCache } from "./logicalServers";

type Listing = { LogicalServers: Logical[]; StatusID?: string };
type Reply = { body: Listing; lastModified: string | null };

export async function requestCatalog(binary: boolean, previous: LogicalServersCache | undefined, ids: string[]) {
  const base = binary ? "vpn/v2/logicals" : "vpn/v1/logicals";
  const query = ids.map(id => "IncludeID[]=" + encodeURIComponent(id)).join("&");
  const unchangedFormat = previous && Boolean(previous.statusId) === binary;
  const since = unchangedFormat && previous.lastModified || new Date(0).toUTCString();
  const {body, lastModified} = await fetchWithUserInfo<Reply, Listing>(
    query ? base + "?" + query : base,
    { headers: { "If-Modified-Since": since, "x-pm-response-truncation-permitted": "true" } },
    (response, body) => ({ body, lastModified: response.headers.get("Last-Modified") }),
  );
  if (!Array.isArray(body?.LogicalServers)) throw new Error("VpnCatalogInvalidResponse");
  const value = body.LogicalServers.map(server => ({...server}));
  if (!binary) {
    value.forEach(calculateLogicalUp);
    return { value, lastModified, time: Date.now() };
  }
  const statusId = body.StatusID;
  if (!statusId || typeof statusId !== "string") throw new Error("VpnCatalogInvalidResponse");
  const {coordinates, country} = await getCountryAndCoordinates();
  const {loads, time} = await getLoads(statusId);
  mergeLoadsIntoLogicals(value, loads, coordinates, country);
  return { value, lastModified, statusId, lastLoadUpdate: time, time: Date.now() };
}
