/* SPDX-License-Identifier: GPL-3.0-only */
export const pages = ["connection", "servers", "features", "account"];
export function restorePage(value) {
  return pages.includes(value)
    ? value
    : {
        world: "connection",
        "split-tunneling": "features",
        settings: "account",
        help: "account",
      }[value] || "connection";
}
const countryLabels = new Map();
const preparedCatalogs = new WeakMap();

export function countryName(code, locale) {
  if (!countryLabels.has(locale)) {
    let display;
    try {
      display = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      // Leave the country code visible if the locale is unavailable.
    }
    countryLabels.set(locale, { display, names: new Map() });
  }
  const { display, names } = countryLabels.get(locale);
  if (!names.has(code)) {
    let name = code || "";
    try {
      name = display?.of(code) || name;
    } catch {
      // Invalid region codes have no localized name.
    }
    names.set(code, name);
  }
  return names.get(code);
}
export function flag(code) {
  return /^[a-z]{2}$/i.test(code || "")
    ? `/vpn/img/flags/${code.toUpperCase() === "UK" ? "gb" : code.toLowerCase()}.svg`
    : "";
}
const isFree = server => server.tier === 0 && !server.secureCore;

function prepareCatalog(servers, locale, freeOnly) {
  if (!preparedCatalogs.has(servers)) preparedCatalogs.set(servers, new Map());
  const catalogs = preparedCatalogs.get(servers);
  const allKey = locale + ":all";
  const key = freeOnly && !catalogs.has(allKey) ? locale + ":free" : allKey;
  if (!catalogs.has(key)) {
    const countries = new Intl.Collator(locale);
    const names = new Intl.Collator(locale, { numeric: true });
    const source = key === allKey ? servers : servers.filter(isFree);
    const entries = source.map(server => {
      const country = countryName(server.country, locale);
      return {
        server,
        country,
        search: [server.name, server.city, server.country, country]
          .join(" ").toLocaleLowerCase(locale),
      };
    });
    entries.sort((a, b) =>
      countries.compare(a.country, b.country) ||
      Number(b.server.available) - Number(a.server.available) ||
      (a.server.load ?? 100) - (b.server.load ?? 100) ||
      names.compare(a.server.name, b.server.name),
    );
    catalogs.set(key, { entries, results: new Map() });
  }
  return catalogs.get(key);
}

export function filterServers(servers, query = "", filter = "available", locale = "pt-BR") {
  const search = query.trim().toLocaleLowerCase(locale);
  const { entries, results } = prepareCatalog(servers, locale, filter === "free");
  const previous = results.get(filter);
  if (previous?.search === search) return previous.servers;
  // A longer prefix can only remove matches from the last result.
  const candidates = previous && search.startsWith(previous.search) ? previous.entries : entries;
  const filtered = candidates.filter(({ server, search: text }) => {
      if (filter === "free" && !isFree(server)) return false;
      if (filter === "available" && !server.allowed) return false;
      if (filter === "secureCore" && !server.secureCore) return false;
      return !search || text.includes(search);
    });
  const matches = filtered.map(({ server }) => server);
  results.set(filter, { search, servers: matches, entries: filtered });
  return matches;
}
export function normalizeDomain(value) {
  const text = value.trim();
  if (!text || /[\s*]/.test(text)) throw new Error("invalidDomain");
  const url = new URL(text.includes("://") ? text : "https://" + text);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname ||
    url.search ||
    url.hash ||
    !["", "/"].includes(url.pathname)
  )
    throw new Error("invalidDomain");
  return url.hostname.toLowerCase().replace(/\.$/, "");
}
export function domainRules(config, mode) {
  return (config.value || []).filter(
    (item) => (item.mode || "exclude") === mode,
  );
}
export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
