/* SPDX-License-Identifier: GPL-3.0-only */
import {filterServers, escapeHtml as e} from "../model";
const emptyServers = [];
export function createConnectionView({model, t, status, active, country, button, serversStatus, listMarkup}) {
  function connectionMarkup() {
    const server = model.state.server;
    const free = filterServers(
      model.snapshot.servers || emptyServers,
      "",
      "free",
      model.locale,
    );
    const recent = (
      model.snapshot.features?.recents?.enabled
        ? model.snapshot.recents || []
        : []
    ).slice(0, 5);
    const connectionStatus = status();
    const fastest = button(t("connectFastest"), connectionStatus === "blocked" ? "retry-fastest" : "fastest", "", connectionStatus === "connected" ? "" : "vpn-primary");
    const controls = connectionStatus === "blocked"
      ? [fastest, button(t("retry"), "retry-connection"), button(t("choose"), "servers")]
      : [
          model.networkBlocked ? "" : active() ? button(t(connectionStatus === "connecting" ? "cancel" : "disconnect"), "disconnect", "", "vpn-primary") : fastest,
          model.connectionUncertain ? button(t("retry"), "refresh") : "",
          connectionStatus === "connected" ? fastest : "",
          button(t("choose"), "servers"),
        ];
    const showRoute = connectionStatus === "connected" && !model.offline && !model.networkBlocked;
    const title = !active() ? t("fastest") : server?.name || t(connectionStatus);
    const location = active() ? [server?.exitCity, country(server?.exitCountry)].filter(Boolean).join(" · ") : t("fastestHelp");
    return `<ui-card as="section" class="vpn-card vpn-status-card" data-status="${connectionStatus}">
    <div class="vpn-status-line">
      <span class="vpn-status-dot" aria-hidden="true"></span>
      <p class="vpn-status" role="status">${e(t(connectionStatus))}</p>
    </div>
    ${title !== t(connectionStatus) ? `<ui-title>${e(title)}</ui-title>` : ""}
    ${location ? `<p>${e(location)}</p>` : ""}
    ${connectionStatus === "connected" && server?.exitIp ? `<p class="vpn-ip">${e(t("exitIp"))}: <strong>${e(server.exitIp)}</strong></p>` : ""}
    ${showRoute ? `<div class="vpn-tab-route" data-vpn-route="checking">
      <span role="status" tabindex="-1">${e(t("tabChecking"))}</span>
      ${button(t("retry"), "check-route", "hidden")}
    </div>` : ""}
    <ui-actions class="vpn-action-row">${controls.join("")}</ui-actions>
  </ui-card>
  ${!active() ? `<div class="vpn-quick">${button(t("random"), "random")}</div>` : ""}
  ${!active() || (model.serversError && !model.connectionUncertain) ? serversStatus() : ""}
  ${free.length ? `<ui-card as="details" class="vpn-card vpn-free" data-free><summary>${e(t("free"))} <span class="vpn-count ui-count">${free.length}</span></summary>${listMarkup(free, "free")}</ui-card>` : ""}
  ${
    recent.length
      ? `<ui-card as="section" class="vpn-card"><ui-title>${e(t("recent"))}</ui-title><ui-actions class="vpn-recents">${recent
          .map((choice, index) => {
            const server = (model.snapshot.servers || []).find(
              (s) => String(s.id) === String(choice.logicalId),
            );
            return button(
              server?.name || country(choice.exitCountry) || t("fastest"),
              "recent",
              `data-index="${index}"`,
            );
          })
          .join("")}</ui-actions></ui-card>`
      : ""
  }`;
  }
  return connectionMarkup;
}
