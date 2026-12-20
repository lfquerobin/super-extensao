"use strict";
// Host-owned icon overlay. Reads only confirmed connection state and effective
// routing rules, never session tokens, proxy passwords or browsing traffic.
// Register synchronously so an already open popup can wake a suspended worker.
chrome.runtime.onMessage?.addListener((message, sender, reply) => {
  if (message?.action !== "vpn:activeRoute" || !sender?.id || sender.id !== chrome.runtime.id) return;
  const page = sender.url?.split(/[?#]/, 1)[0];
  if (!["popup.html", "options.html"].some(path => page === chrome.runtime.getURL(path))) return;
  const host = globalThis.SuperModuleHost;
  void Promise.resolve(host?.ready).then(() => {
    if (host && !host.isEnabled("vpn")) return "unavailable";
    return globalThis.SuperVpnIndicator.activeRoute(sender.tab?.windowId ?? message.windowId);
  }).then(reply, () => reply("unavailable"));
  return true;
});
(function register(start) {if (globalThis.SuperModuleHost) SuperModuleHost.register('vpn',start);else start();})(() => {
  const COLORS = { direct: "#287de0", protected: "#18a568", blocked: "#d64b5b" };
  const BASE = { 16: "icons/icon16.png", 32: "icons/icon32.png" };
  const rendered = new Map(), applied = new Map();
  let reader = () => ({ connected: false }), revision = 0, queue = Promise.resolve();

  const usesVpn = globalThis.SuperVpnRouting.usesVpn;
  async function icon(mode) {
    if (!rendered.has(mode)) rendered.set(mode, (async () => {
      const result = {};
      for (const [sizeText, path] of Object.entries(BASE)) {
        const size = Number(sizeText);
        const bitmap = await createImageBitmap(await (await fetch(chrome.runtime.getURL(path))).blob());
        const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0, size, size);
        bitmap.close();
        const radius = size * .22, x = size - radius - size * .025, y = radius + size * .025;
        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = COLORS[mode]; ctx.fill();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = size * .055; ctx.stroke();
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath();
        if (mode === "protected") { ctx.moveTo(x - radius * .45, y); ctx.lineTo(x - radius * .1, y + radius * .3); ctx.lineTo(x + radius * .45, y - radius * .35); }
        else if (mode === "blocked") { ctx.moveTo(x, y - radius * .5); ctx.lineTo(x, y + radius * .1); ctx.moveTo(x, y + radius * .48); ctx.lineTo(x, y + radius * .5); }
        else { ctx.moveTo(x - radius * .35, y); ctx.lineTo(x + radius * .35, y); }
        ctx.stroke();
        result[size] = ctx.getImageData(0, 0, size, size);
      }
      return result;
    })().catch((error) => { rendered.delete(mode); throw error; }));
    return rendered.get(mode);
  }
  const dirty = new Set();
  let scheduled = false, full = false;
  function schedule() {
    if (scheduled) return queue;
    scheduled = true;
    queue = queue.catch(() => {}).then(() => {
      scheduled = false;
      const ids = full || !chrome.tabs.get ? null : [...dirty];
      dirty.clear();
      full = false;
      return update(revision, ids);
    });
    return queue;
  }
  function refresh() {
    revision++;
    full = true;
    return schedule();
  }
  function controlsProxy(incognito) {
    return new Promise((resolve) => {
      if (!chrome.proxy?.settings?.get) return resolve(false);
      chrome.proxy.settings.get({ incognito }, (details) => {
        if (chrome.runtime.lastError) return resolve(false);
        const config = details?.value, proxy = config?.rules?.singleProxy;
        const routed = config?.mode === "fixed_servers" && proxy?.host && !(proxy.host === "localhost" && proxy.port === 9)
          || config?.mode === "pac_script" && config.pacScript?.mandatory && config.pacScript.data;
        resolve(details?.levelOfControl === "controlled_by_this_extension" && !!routed);
      });
    });
  }
  // The popup gets just the routing verdict. Do not expose the URL, policy
  // or session, or infer the route from uncommitted settings in the form.
  async function activeRoute(windowId) {
    // A persistent side panel can outlive focus changes to unrelated windows.
    if (!Number.isInteger(windowId) || windowId < 0) return "unavailable";
    const ticket = revision;
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (!tab || tab.pendingUrl || !/^https?:$/.test(new URL(tab.url).protocol)) return "unavailable";
    if (!await controlsProxy(!!tab.incognito)) return "unavailable";
    const snapshot = reader();
    if (ticket !== revision || !snapshot?.connected || snapshot.blocked) return "unavailable";
    return usesVpn(tab.url, snapshot) ? "protected" : "direct";
  }
  function setTabAction(method, details) {
    return new Promise((resolve, reject) => {
      chrome.action[method](details, () => {
        // Reading lastError in the callback consumes the error if the tab closed
        // between tabs.query() and this per-tab action (also in callback-only hosts).
        const message = chrome.runtime.lastError?.message;
        if (message) reject(new Error(message));
        else resolve();
      });
    });
  }
  async function update(ticket, ids) {
    if (ticket !== revision) return;
    try {
      const snapshot = reader() || {};
      const affected = ids === null ? chrome.tabs.query({}) :
        Promise.all(ids.map(id => chrome.tabs.get(id).catch(() => null))).then(list => list.filter(Boolean));
      const [tabs, locale] = await Promise.all([affected, SuperPreferences.locale.get()]);
      if (ticket !== revision) return;
      const regularProxy = snapshot.connected && await controlsProxy(false);
      const privateProxy = snapshot.connected && tabs.some((tab) => tab.incognito) && await controlsProxy(true);
      if (ticket !== revision) return;
      for (const tab of tabs) {
        if (!Number.isInteger(tab.id)) continue;
        const controlled = tab.incognito ? privateProxy : regularProxy;
        const mode = snapshot.blocked || snapshot.connected && !controlled ? "blocked" : !snapshot.connected || !controlled ? "off" : usesVpn(tab.url, snapshot) ? "protected" : "direct";
        const key = `${mode}:${locale}:${snapshot.connectionRevision ?? 0}`;
        if (applied.get(tab.id) === key) continue;
        const title = mode === "blocked" ? (locale === "pt-BR" ? "Super Extensão · VPN interrompida: bloqueio de segurança acionado" : "Super Extensão · VPN interrupted: safety blocking triggered") : mode === "off" ? "Super Extensão" : locale === "pt-BR"
          ? `Super Extensão · VPN ativa: ${mode === "protected" ? "este site usa a VPN" : "este site não usa a VPN"}`
          : `Super Extensão · VPN connected: ${mode === "protected" ? "this site uses the VPN" : "this site bypasses the VPN"}`;
        const payload = mode === "off" ? { path: BASE } : { imageData: await icon(mode) };
        if (ticket !== revision) return;
        try {
          await setTabAction("setIcon", { tabId: tab.id, ...payload });
          await setTabAction("setTitle", { tabId: tab.id, title });
          if (ticket === revision && !dirty.has(tab.id)) applied.set(tab.id, key);
        } catch { /* The tab may have closed while its icon was being prepared. */ }
      }
    } catch (error) { console.warn("VPN indicator:", error); }
  }
  globalThis.SuperVpnIndicator = {
    attach(getSnapshot) { reader = getSnapshot; void refresh(); },
    refresh,
    usesVpn,
    activeRoute,
  };
  function refreshTab(id) {
    // Chromium clears tab-specific action values on a committed navigation.
    // A same-color destination/reload must not reuse our previous "applied" cache.
    applied.delete(id);
    if (!Number.isInteger(id)) return refresh();
    dirty.add(id);
    return schedule();
  }
  chrome.tabs?.onActivated?.addListener(({ tabId }) => { refreshTab(tabId); });
  chrome.tabs?.onUpdated?.addListener((id, change) => {
    if (change.url || change.status === "loading" || change.status === "complete") refreshTab(id);
  });
  chrome.tabs?.onCreated?.addListener((tab) => { refreshTab(tab.id); });
  chrome.tabs?.onReplaced?.addListener((added, removed) => { applied.delete(removed); refreshTab(added); });
  chrome.tabs?.onRemoved?.addListener((id) => { applied.delete(id); dirty.delete(id); });
  chrome.windows?.onFocusChanged?.addListener(() => { void refresh(); });
  chrome.proxy?.settings?.onChange?.addListener(() => {
    // Proxy changes may invalidate browser action values even when routing keeps
    // the same color. Confirmation will refresh again with the new connection.
    applied.clear();
    void refresh();
  });
  chrome.storage?.onChanged?.addListener((changes) => {
    if ("tabliss/config/locale" in changes) void refresh();
  });
});
