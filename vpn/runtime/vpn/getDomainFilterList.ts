import type { WebsiteFilter } from "./WebsiteFilter";

function normalize(value: string) {
  const name = value.trim().toLowerCase().replace(/\.$/, "");
  if (/^[\x00-\x7f]*$/.test(name) || /[\s/#?@:\\%]/.test(name)) return name;
  try {
    return new URL("https://" + name).hostname.replace(/\.$/, "");
  } catch {
    return name;
  }
}

export function getDomainFilterList(sites: WebsiteFilter[]) {
  return sites.flatMap(site => {
    const name = normalize(site.domain);
    return site.withSubDomains ? [name, "." + name] : [name];
  });
}
