import { getDomainFilterList } from "./getDomainFilterList";
import { SplitTunnelingMode, type StoredWebsiteFilterList } from "./WebsiteFilter";

export function getSplitTunnelingConfig(_tier:number, list: StoredWebsiteFilterList) {
  const fallback = SplitTunnelingMode.Exclude;
  const mode = list.enabled === false ? fallback : list.mode || fallback;
  const sites = list.enabled === false ? [] : list.value.filter(rule => (rule.mode || fallback) === mode);
  return {mode, filteredDomains:getDomainFilterList(sites)};
}
