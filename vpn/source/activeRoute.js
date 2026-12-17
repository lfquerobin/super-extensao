/* SPDX-License-Identifier: GPL-3.0-only */
// Resolve only the active tab. Ignore late replies after a navigation, a proxy
// change or a new connection, without rebuilding the server list or moving focus.
export function bindActiveRoute(root, browser, t) {
  let ticket = 0, timer, connection, verdict = "checking";
  const subscriptions = [];
  const labels = {
    checking: "tabChecking", protected: "tabProtected",
    direct: "tabDirect", unavailable: "tabUnavailable",
  };
  function paint() {
    const row = root.querySelector("[data-vpn-route]");
    if (!row) return;
    row.dataset.vpnRoute = verdict;
    const status = row.querySelector("[role=status]");
    const button = row.querySelector("button");
    status.textContent = t(labels[verdict]);
    if (button === root.ownerDocument.activeElement && verdict !== "unavailable")
      status.focus({preventScroll: true});
    button.hidden = verdict !== "unavailable";
  }
  async function refresh() {
    const request = ++ticket;
    clearTimeout(timer);
    if (!connection || root.closest("[hidden]")) return;
    const finish = result => {
      if (request !== ticket) return;
      ++ticket;
      clearTimeout(timer);
      verdict = ["direct", "protected"].includes(result) ? result : "unavailable";
      paint();
    };
    verdict = "checking";
    paint();
    timer = setTimeout(() => finish(), 3500);
    try {
      const {id: windowId} = await browser.windows.getCurrent();
      if (request !== ticket) return;
      if (!Number.isInteger(windowId) || windowId < 0) return finish();
      finish(await browser.runtime.sendMessage({action:"vpn:activeRoute", windowId}));
    } catch { finish(); }
  }
  function listen(event, fn) {
    if (!event?.addListener) return;
    event.addListener(fn);
    subscriptions.push(() => event.removeListener?.(fn));
  }
  listen(browser?.tabs?.onActivated, refresh);
  listen(browser?.tabs?.onUpdated, (_id, change, tab) => {
    if (tab?.active && (change.url || change.status)) refresh();
  });
  listen(browser?.windows?.onFocusChanged, refresh);
  listen(browser?.proxy?.settings?.onChange, refresh);
  return {
    refresh,
    sync(state) {
      if (state !== connection) {
        connection = state;
        refresh();
      } else paint();
    },
    dispose() {
      ++ticket;
      clearTimeout(timer);
      subscriptions.forEach(stop => stop());
    },
  };
}
