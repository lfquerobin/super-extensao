"use strict";

// Only explicit preferences cross the device boundary. In particular, neither a
// superVpn: prefix nor the set of keys saved by the cleanup worker is portable.
const rules = require("../../rules.js");
const modules = require("../../modules.js");
const localeKey = "tabliss/config/locale";
const appearance = {theme: "dark", popupHeight: 580, locale: "pt-BR"};
const cleanup = {
  ...rules.filterDefaults(), enabled: true, clearHistory: true, clearCache: false,
  clearCookies: false, clearDownloads: false, clearFormData: false,
  clearLocalStorage: false, cleanupNotifications: true,
};
// Changing the running VPN or disabling the sync engine requires local actions.
const moduleIds = ["cleanup", "autoplay", "tabs", "newtab"];
const vpnToggles = ["auto-connect", "secure-core", "notifications-enabled", "recents", "reconnect-fastest"];
const split = "split-tunneling";
const vpnKey = key => "superVpn:" + key;
const vpnFields = [...vpnToggles, split];
const localKeys = {
  appearance: ["theme", "popupHeight"],
  cleanup: Object.keys(cleanup),
  modules: moduleIds.map(modules.key),
  autoplay: ["autoplay"],
  tabs: ["tabGuard"],
  vpn: vpnFields.map(vpnKey),
};

function check(ok) {
  if (!ok) throw Object.assign(Error("SyncInvalidFile"), {code:"SyncInvalidFile"});
}
function fields(value, keys) {
  check(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(k => keys.includes(k)));
}
function bool(value) { check(typeof value === "boolean"); }
function mode(value) { check(value === "include" || value === "exclude"); }
function domain(value, ports = false) {
  try {
    check(typeof value === "string" && value.length <= 1024 && value === rules.normalizeDomain(value));
    check(ports || new URL("https://" + value).hostname === value);
    check(!["__proto__", "constructor", "prototype"].includes(value));
  } catch { check(false); }
}
function validateSplit(config) {
  fields(config, ["enabled","blockDirectOnFailure","mode","value"]);
  if ("mode" in config) mode(config.mode);
  if ("enabled" in config) bool(config.enabled);
  if ("blockDirectOnFailure" in config) bool(config.blockDirectOnFailure);
  check(Array.isArray(config.value));
  for (const site of config.value) {
    fields(site, ["domain","withSubDomains","mode"]);
    domain(site.domain);
    bool(site.withSubDomains);
    if ("mode" in site) mode(site.mode);
  }
}

function validate(data) {
  if (Object.hasOwn(data, "appearance")) {
    const value = data.appearance;
    fields(value, Object.keys(appearance));
    if ("theme" in value) check(["dark","light","system"].includes(value.theme));
    if ("locale" in value) check(["pt-BR","en"].includes(value.locale));
    if ("popupHeight" in value) check(Number.isInteger(value.popupHeight) && value.popupHeight >= 360 && value.popupHeight <= 600);
  }
  if (Object.hasOwn(data, "modules")) {
    fields(data.modules, moduleIds);
    Object.values(data.modules).forEach(bool);
  }
  if (Object.hasOwn(data, "cleanup")) {
    fields(data.cleanup, localKeys.cleanup);
    for (const [key, value] of Object.entries(data.cleanup)) {
      if (Array.isArray(cleanup[key])) {
        check(Array.isArray(value) && value.length === new Set(value).size);
        for (const item of value) domain(item, true);
      } else if (typeof cleanup[key] === "string") mode(value);
      else bool(value);
    }
  }
  if (Object.hasOwn(data, "autoplay")) {
    const value = data.autoplay;
    fields(value, ["enabled","globalBehavior","siteSettings"]);
    if ("enabled" in value) bool(value.enabled);
    const policy = v => check(v === "allow" || v === "block");
    if ("globalBehavior" in value) policy(value.globalBehavior);
    if ("siteSettings" in value) {
      const settings = value.siteSettings;
      check(settings && typeof settings === "object" && !Array.isArray(settings));
      for (const [key, rule] of Object.entries(settings)) {
        domain(key);
        policy(rule);
      }
    }
  }
  if (Object.hasOwn(data, "tabs")) {
    fields(data.tabs, ["enabled","scope","singleNewTab","newTabLast"]);
    for (const [key, value] of Object.entries(data.tabs)) {
      if (key === "scope") check(["last","first","every"].includes(value));
      else bool(value);
    }
  }
  if (Object.hasOwn(data, "vpn")) {
    fields(data.vpn, vpnFields);
    for (const [key, value] of Object.entries(data.vpn)) {
      if (key === split) validateSplit(value);
      else bool(value);
    }
  }
}

// The installer writes default cleanup and appearance values even before the
// first edit. Omit these so a fresh installation can adopt another profile.
function overrides(values, defaults) {
  return Object.fromEntries(Object.entries(defaults).filter(([key, fallback]) =>
    Object.hasOwn(values, key) && JSON.stringify(values[key]) !== JSON.stringify(fallback)
  ).map(([key]) => [key, values[key]]));
}

async function read(api, categories) {
  const keys = Object.keys(localKeys).filter(name => categories.includes(name)).flatMap(name => localKeys[name]);
  if (!keys.length) return {};
  const local = await api.storage.local.get(keys);
  const data = {};
  if (categories.includes("appearance")) {
    const sync = await api.storage.sync.get([localeKey]);
    const values = {theme: local.theme ?? "dark", popupHeight: local.popupHeight ?? 580,
      locale: /^en(?:[-_]|$)/i.test(sync[localeKey]) ? "en" : "pt-BR"};
    if (values.theme === "auto") values.theme = "system";
    data.appearance = overrides(values, appearance);
  }
  if (categories.includes("cleanup")) data.cleanup = overrides(local, cleanup);
  if (categories.includes("modules")) {
    data.modules = {};
    for (const id of moduleIds) {
      if (Object.hasOwn(local, modules.key(id))) data.modules[id] = local[modules.key(id)];
    }
  }
  if (categories.includes("autoplay")) data.autoplay = local.autoplay ?? {};
  if (categories.includes("tabs")) data.tabs = local.tabGuard ?? {};
  if (categories.includes("vpn")) {
    data.vpn = {};
    for (const key of vpnFields) {
      const record = local[vpnKey(key)];
      if (record !== undefined) data.vpn[key] = key === split ? record : record.value;
    }
  }
  validate(data);
  return data;
}

async function apply(api, data) {
  validate(data);
  const patch = {}, remove = [];
  const local = api.storage.local;
  if (data.appearance) {
    const {theme, popupHeight, locale} = {...appearance, ...data.appearance};
    await api.storage.sync.set({[localeKey]: locale});
    Object.assign(patch, {theme, popupHeight});
  }
  if (data.cleanup) Object.assign(patch, cleanup, data.cleanup);
  if (data.modules) {
    const current = await local.get(localKeys.modules);
    for (const id of moduleIds) {
      const key = modules.key(id);
      if (id === "cleanup" && (current[key] ?? true) !== (data.modules[id] ?? true)) {
        // Never replay a pending deletion when re-enabling a module.
        Object.assign(patch, {pendingSession:null, pendingClear:false, lastExitTime:null, pendingClearNotification:null});
      }
      if (Object.hasOwn(data.modules, id)) patch[key] = data.modules[id];
      else if (Object.hasOwn(current, key)) remove.push(key);
    }
  }
  if (data.autoplay) patch.autoplay = data.autoplay;
  if (data.tabs) patch.tabGuard = data.tabs;
  if (data.vpn) {
    const current = await local.get(localKeys.vpn);
    for (const key of vpnFields) {
      const name = vpnKey(key);
      if (Object.hasOwn(data.vpn, key)) {
        patch[name] = key === split ? data.vpn[key] : {value:data.vpn[key]};
      } else if (Object.hasOwn(current, name)) remove.push(name);
    }
  }
  if (Object.keys(patch).length) await local.set(patch);
  if (remove.length) await local.remove(remove);
}

function matches(changes, area) {
  return area === "sync" ? Object.hasOwn(changes, localeKey) :
    area === "local" && Object.values(localKeys).some(keys => keys.some(key => Object.hasOwn(changes, key)));
}
module.exports = {read, apply, validate, matches};
