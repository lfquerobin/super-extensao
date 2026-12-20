/* SPDX-License-Identifier: GPL-3.0-only */
import {flag, filterServers, escapeHtml as e} from "../model";
import {asyncStateMarkup} from "../../../ui/async-state.js";
const emptyServers = [];
export function createServerViews({model, t, country, button, openCountries}) {
  const countryGroups = new WeakMap();
  function countryFlag(code) {
    const src = flag(code);
    return src
      ? `<img class="vpn-flag" src="${e(src)}" alt="" width="24" height="18" loading="lazy">`
      : "";
  }
  function serverRows(servers, key) {
    const limit = model.limits[key] || 50;
    return (
      servers
        .slice(0, limit)
        .map((server) => {
          const label = server.name + (server.city ? " · " + server.city : "");
          const meta = !server.allowed ? t("paid") : !server.available ? t("maintenance") : Number.isFinite(server.load) ? `${t("load")} ${Math.round(server.load)}%` : "";
          const unavailable = model.needsLogin || model.serversLoading || model.serversError || !server.available || !server.allowed;
          return `<ui-button type="button" class="vpn-server" data-action="connect" data-server="${e(server.id)}" ${model.busy || unavailable ? "disabled" : ""} aria-label="${e([unavailable ? "" : t("connect"), label, server.secureCore ? "Secure Core" : "", meta].filter(Boolean).join(" · "))}"><span><strong>${e(server.name)}</strong><small>${e(server.city || country(server.country))}${server.secureCore ? " · Secure Core" : ""}</small></span><span class="vpn-server-meta">${e(meta || t("connect"))}</span></ui-button>`;
        })
        .join("") +
      (servers.length > limit
        ? button(t("more"), "more", `data-list="${e(key)}"`)
        : "")
    );
  }
  function listMarkup(servers, list) {
    if (!countryGroups.has(servers)) {
      const groups = new Map();
      for (const server of servers) {
        const code = server.country || "";
        if (!groups.has(code)) groups.set(code, []);
        groups.get(code).push(server);
      }
      countryGroups.set(servers, groups);
    }
    const groups = countryGroups.get(servers);
    if (!groups.size) return `<ui-empty as="p" role="status">${e(t("empty"))}</ui-empty>`;
    return `<div class="vpn-countries">${[...groups]
      .map(([code, items]) => {
        const key = list + ":" + code;
        const open = openCountries.has(key);
        return `<details class="vpn-country-group" data-country-group="${e(key)}" ${open ? "open" : ""}><summary>${countryFlag(code)}<span>${e(country(code))}</span><span class="vpn-count ui-count">${items.length}</span></summary>${open ? `<div class="vpn-country-servers">${serverRows(items, key)}</div>` : ""}</details>`;
      })
      .join("")}</div>`;
  }
  const serversStatus = () => asyncStateMarkup({
    kind: model.serversLoading ? "loading" : model.serversError ? "error" : "",
    text: model.serversLoading ? t(Array.isArray(model.snapshot.servers) ? "updatingServers" : "loadingServers") : model.serversError,
    retry: model.serversError ? t("retry") : "", action: "refresh", disabled: model.busy,
  });
  function serverMarkup() {
    const servers = filterServers(
      model.snapshot.servers || emptyServers,
      model.query,
      model.filter,
      model.locale,
    );
    const status = serversStatus();
    const list = Array.isArray(model.snapshot.servers) || !status ? listMarkup(servers, "servers") : "";
    return `<ui-card as="section" class="vpn-card vpn-catalog"><ui-heading class="vpn-section-heading"><ui-title>${e(t("servers"))} <span class="vpn-count ui-count">${servers.length}</span></ui-title>${model.serversError ? "" : button(t("refresh"), "refresh")}</ui-heading><ui-field class="vpn-field vpn-search ui-search ui-focus-within"><ui-sr>${e(t("search"))}</ui-sr><ui-control type="search" data-field="search" placeholder="${e(t("search"))}" value="${e(model.query)}" /></ui-field><ui-field class="vpn-field"><ui-sr>${e(t("servers"))}</ui-sr><ui-control as="select" data-field="server-filter">${["available", "free", "all", "secureCore"].map((filter) => `<option value="${filter}" ${model.filter === filter ? "selected" : ""}>${e(t(filter))}</option>`).join("")}</ui-control></ui-field>${status}${list}</ui-card>`;
  }
  return {listMarkup, serversStatus, serverMarkup};
}
