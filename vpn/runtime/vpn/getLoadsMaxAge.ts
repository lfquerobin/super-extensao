import { getLogicalLoadsRefreshInterval } from "../intervals";
import { getElapsedMillisecondsSinceLastActivity } from "../tools/activity";

export async function getLoadsMaxAge() {
  const hours = (await getElapsedMillisecondsSinceLastActivity()) / 3600000;
  return getLogicalLoadsRefreshInterval() * (hours < 3 ? 0.5 : hours < 24 ? 2 : 4);
}
