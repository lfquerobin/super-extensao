"use strict";
const $ = id => document.getElementById(id);
const cleanupFields = ["clearHistory", "clearCache", "clearCookies", "clearDownloads", "clearFormData", "clearLocalStorage"];
const deepFields = ["clearServiceWorkers","clearCacheStorage","clearIndexedDB","clearFileSystems","clearReaderCache"];
const TOGGLES = ["enabled", ...cleanupFields, ...deepFields];
function cleanupPreset(...active) {
  return Object.fromEntries([...cleanupFields,...deepFields].map(key => [key, active.includes(key)]));
}
const PRESETS = {
  safe: cleanupPreset("clearHistory"),
  standard: cleanupPreset("clearHistory", "clearCache"),
  strong: cleanupPreset(...cleanupFields)
};
const DEFAULTS = {
  ...ClearRules.filterDefaults(), ...PRESETS.safe, enabled: true, paused: false, pauseUntil: null
};
const LABELS = {history:SuperI18n.text("histórico"), cache:SuperI18n.text("cache"), cookies:SuperI18n.text("cookies"), downloads:SuperI18n.text("histórico de downloads"), formData:SuperI18n.text("formulários"), localStorage:SuperI18n.text("armazenamento local")};
for (const key of deepFields) {
  const type = key[5].toLowerCase() + key.slice(6);
  Object.defineProperty(LABELS,type,{get:()=>SuperI18n.t("uiDeep"+(type==="readerCache" ? "Reader" : key.slice(5)))});
}
let bookmarkImporter;
const domainEditors = [];
let mutationQueue = Promise.resolve();

let lastNotice;
const modeNotices = new Map();
function showError(error, tab, field) {
  lastNotice = {literal: error?.message || String(error), kind: "error", tab, field};
  renderNotice();
  if (field?.getAttribute("aria-invalid") === "true") {
    $("error").scrollIntoView?.({block:"nearest", behavior:"instant"});
  }
}
function renderNotice() {
  const tab = document.body.dataset.activeTab;
  const modeNotice = modeNotices.get(tab === "bookmarks" ? importType() :
    Object.keys(EXCEPTION_LISTS).find(type => EXCEPTION_LISTS[type].tab === tab));
  const notice = modeNotice || (lastNotice?.tab && lastNotice.tab !== document.body.dataset.activeTab ? undefined : lastNotice);
  const message = notice?.key ? SuperI18n.t(notice.key, notice.values) : notice ? SuperI18n.text(notice.literal) : "";
  const error = $("error");
  const previous = document.querySelector('[data-domain-input][aria-describedby="error"]');
  if (previous !== (notice?.field || null)) {
    previous?.removeAttribute("aria-invalid");
    previous?.removeAttribute("aria-describedby");
    const field = notice?.field;
    (field?.closest("label") || $("preferenceFeedback")).after(error);
    field?.setAttribute("aria-invalid", "true");
    field?.setAttribute("aria-describedby", "error");
  }
  error.hidden = notice?.kind !== "error";
  error.textContent = error.hidden ? "" : message;
  if (notice?.retry) {
    SuperAsyncState.renderAsyncState(error, {kind:"error", text:message, retry:SuperI18n.t("uiModulesRetry")}, notice.retry);
  } else if (!error.hidden) SuperAsyncState.applyStatePresentation(error, "error");
  SuperAsyncState.renderAsyncState($("popupStatus"), notice && error.hidden && notice.kind !== "success" ? {
    kind: notice.kind, text: message, ...(notice.kind === "loading" ? {progress:null} : {})
  } : {});
}
function clearNotice(tab) {
  if (!tab || lastNotice?.tab === tab) lastNotice = undefined;
  renderNotice();
}
function notify(message, kind, tab) { lastNotice = {literal:message, kind, tab}; renderNotice(); }
function notifyMessage(key, values, kind, tab) { lastNotice = {key, values, kind, tab}; renderNotice(); }
function handle(action, tab) {
  return async (...args) => {
    try { return await action(...args); }
    catch (error) { showError(error, tab); }
  };
}
function serializeMutation(action) {
  // Popup and options page can edit the same list from different windows.
  const result = mutationQueue.catch(() => {}).then(() =>
    navigator.locks?.request ? navigator.locks.request("super-extension:popup-settings", () => action()) : action());
  mutationQueue = result.catch(() => {});
  return result;
}
// Coalesce by field (or domain), never by replacing a whole settings object.
// A successful batch acknowledges only the exact entries it captured.
function draftSaver(section, write, label) {
  const draft = new Map();
  let revision = 0, state;
  function render() {
    if (!state) return;
    const {saving, error} = state;
    const host = $(section + "Save");
    if (!saving && !error) return host.replaceChildren();
    const text = (label ? SuperI18n.t(label) + " · " : "") + SuperI18n.t(saving ? "uiPopupSaving" : "uiPopupSaveFailed");
    if (saving) return SuperAsyncState.renderAsyncState(host, {kind:"loading", text});
    SuperAsyncState.renderAsyncState(host, {
      kind: "error", text, retry: SuperI18n.t("uiModulesRetry")
    }, queue.retry);
  }
  const queue = SuperAutoSave.createAutoSave({
    async write() {
      const batch = new Map(draft);
      if (!batch.size) return;
      await write(Object.fromEntries([...batch].map(([key, entry]) => [key, entry.value])));
      for (const [key, entry] of batch) if (draft.get(key) === entry) draft.delete(key);
    },
    onState: SuperAutoSave.delayedSaveFeedback(next => {
      state = next;
      render();
    })
  });
  SuperI18n.watch(render);
  return {
    set(patch) {
      for (const [key, value] of Object.entries(patch)) draft.set(key, {value});
      return queue.set(++revision);
    },
    has: key => draft.has(key),
    values: () => Object.fromEntries([...draft].map(([key, entry]) => [key, entry.value])),
    flush: queue.flush,
    get failed() {return Boolean(queue.error);}
  };
}
async function initToolbarView() {
  if (!chrome.sidePanel?.setPanelBehavior || !chrome.action?.setPopup) return;
  const select = $("toolbarView");
  const feedback = $("toolbarViewSave");
  $("toolbarViewGroup").hidden = false;
  const save = draftSaver("toolbarView", async ({view}) => {
    const result = await chrome.runtime.sendMessage({action:"toolbar:setView", view});
    if (!result?.ok) throw Error("Toolbar view change failed");
  });
  select.addEventListener("change", () => {
    if (["popup", "sidepanel"].includes(select.value)) save.set({view:select.value});
  });
  let revision = 0;
  function display(view) {
    if (!save.has("view")) select.value = view === "sidepanel" ? view : "popup";
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.toolbarView) return;
    revision++;
    display(changes.toolbarView.newValue);
  });
  async function load() {
    const start = revision;
    try {
      const {toolbarView} = await chrome.storage.local.get({toolbarView:"popup"});
      if (revision === start) display(toolbarView);
      select.disabled = false;
      feedback.replaceChildren();
    } catch {
      SuperAsyncState.renderAsyncState(feedback, {
        kind:"error", text:SuperI18n.t("uiToolbarViewReadFailed"), retry:SuperI18n.t("uiModulesRetry")
      }, load);
    }
  }
  await load();
}
const EXCEPTION_LISTS = {
  history: {key:"excludedHistorySites", tab:"history", prefix:"history"},
  cookies: {key:"excludedSites", tab:"exceptions", prefix:""},
  cache: {key:"excludedCacheSites", tab:"cache", prefix:"cache"},
  localStorage: {key:"excludedLocalStorageSites", tab:"local-storage", prefix:"localStorage"}
};
const currentModes = Object.fromEntries(Object.keys(EXCEPTION_LISTS).map(type => [type,'exclude']));
const listRevisions = {};
const pendingModes = new Set();
const unavailableFilters = new Set();
const clearingLists = new Set();
function filterTarget(type, mode = currentModes[type]) {
  const filter = ClearRules.SITE_FILTERS[type];
  if (!filter) throw Error('Invalid cleanup filter');
  mode = ClearRules.normalizeMode(mode);
  return {...filter,mode,key:mode === 'include' ? filter.includeKey : filter.excludeKey};
}
const importAll = () => $("importAll").checked;
const mirrorImport = () => $("importStrategy").value === "mirror";
const importScope = () => [importType(),currentModes[importType()],importAll(),mirrorImport()].join('/');
function destinationsForImport() {
  const mode = currentModes[importType()];
  return (importAll() ? Object.keys(EXCEPTION_LISTS) : [importType()]).map(type => ({
    type, ...filterTarget(type,mode), label:SuperI18n.text(LABELS[type])
  }));
}
function scopeTarget(scope) {
  const [type,mode] = scope.split('/');
  return {type,...filterTarget(type,mode)};
}
function modeHelp(mode, count) {
  return SuperI18n.t(mode === 'include' ? count ? 'uiCleanupIncludeHelp' : 'uiCleanupIncludeEmpty' : 'uiCleanupExcludeHelp');
}
const listElement = (type, name) => $(EXCEPTION_LISTS[type].prefix ? EXCEPTION_LISTS[type].prefix + name[0].toUpperCase() + name.slice(1) : name);
const importType = () => Object.hasOwn(EXCEPTION_LISTS, $("importTarget").value) ? $("importTarget").value : "cookies";
const CLEANUP_TABS = ["cleanup", "history", "exceptions", "cache", "local-storage", "bookmarks"];
const NAV_TABS = [...CLEANUP_TABS, "autoplay", "tabs", "sync", "vpn", "modules"];
let lastCleanupTab = "cleanup";
const saveView = SuperAutoSave.createAutoSave({
  write: popupView => chrome.storage.local.set({popupView}),
  onState: state => { if (state.error && !state.saving) showError(state.error); },
});
function updateOptionsLink() {
  const link = $("openOptions");
  if (!link) return;
  const tab = document.body.dataset.activeTab;
  // Vue Router owns the hash. Carry only a recognized sync route between surfaces.
  const route = tab === "sync" && /^#\/(?:new|importexport|connections|options\/[\w.-]+)?$/.test(location.hash)
    ? location.hash : "";
  link.href = "options.html?section=" + tab + route;
}
function activateTab(tab, persist = true) {
  if (!NAV_TABS.includes(tab)) tab = "cleanup";
  const module = CLEANUP_TABS.includes(tab) ? 'cleanup' : tab;
  if (module !== 'modules' && globalThis.SuperModulesUI && !SuperModulesUI.isEnabled(module)) tab = 'modules';
  const changed = document.body.dataset.activeTab !== tab;
  document.body.dataset.activeTab = tab;
  updateOptionsLink();
  const isCleanup = CLEANUP_TABS.includes(tab);
  if (isCleanup) lastCleanupTab = tab;
  $("cleanupSubmenu").hidden = !isCleanup;
  $("cleanupActions").hidden = tab !== "cleanup";
  $("cleanupFooter").hidden = tab !== "cleanup";
  if (tab !== "cleanup") $("cleanupHistory").open = false;
  $("syncSubmenu").hidden = tab !== "sync";
  $("vpnSubmenu").hidden = tab !== "vpn";
  $("section-cleanup").classList.toggle("active", isCleanup);
  $("section-cleanup").setAttribute("aria-pressed", String(isCleanup));
  for (const name of NAV_TABS) {
    $("panel-" + name).hidden = name !== tab;
    $("tab-" + name).classList.toggle("active", name === tab);
    $("tab-" + name).setAttribute("aria-pressed", String(name === tab));
  }
  renderNotice();
  if (changed) {
    document.querySelector("body > main").scrollTop = 0;
  }
  if (persist) void saveView.set({tab, lastCleanupTab});
  document.dispatchEvent(new CustomEvent("super-extension:panel-selected", {detail:tab}));
}
function refreshPresets() {
  for (const type of Object.keys(EXCEPTION_LISTS)) {
    listElement(type, 'filterInactive').hidden = $("clear" + type[0].toUpperCase() + type.slice(1)).checked;
  }
  document.querySelectorAll("[data-preset]").forEach(button => {
    const active = Object.entries(PRESETS[button.dataset.preset]).every(([key, value]) => $(key).checked === value);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}
const CLEANUP_STATUS = {
  completed: "uiCleanupCompleted", partial: "uiCleanupPartial", failed: "uiCleanupFailed",
  blocked: "uiCleanupBlocked", unknown: "uiCleanupUnknown", running: "uiCleanupRunning",
  pending: "uiCleanupPending", skipped: "uiCleanupSkipped"
};
const cleanupStatus = state => SuperI18n.t(CLEANUP_STATUS[state] || CLEANUP_STATUS.unknown);
const cleanupTrigger = trigger => SuperI18n.text(({manual: "Manual", exit: "Ao fechar", startup: "Recuperação na abertura"})[trigger] || "Automática");
const cleanupTime = report => new Date(report.finishedAt || report.startedAt).toLocaleString(SuperI18n.locale);

function renderCleanupItems(container, report, pending) {
  container.replaceChildren(...report.items.map(item => {
    const row = document.createElement("li");
    const scope = item.scope === "exclude" ? "uiCleanupReportExclude" : item.scope === "include" ? "uiCleanupReportInclude" : null;
    row.textContent = `${SuperI18n.text(LABELS[item.type] || item.type)} · ${cleanupStatus(item.status)}`;
    if (scope && item.status === "completed") row.append(" · ", SuperI18n.t(scope));
    if (item.checked !== undefined && (!item.deferred || item.checked || item.unchecked)) {
      row.append(" · ", SuperI18n.t(item.checked || item.unchecked ? "uiDeepCounts" : "uiDeepNoTabs",item));
    }
    if (item.deferred) {
      const waiting = pending.filter(entry=>entry?.id===report.id && entry.types?.includes(item.type)).length;
      const revisited = item.revisited || 0;
      row.append(" · ",SuperI18n.t("uiDeepLater",{waiting,revisited,found:item.foundLater || 0,
        expired:Math.max(0,item.deferred-revisited-waiting)}));
    }
    if (item.historyUnavailable || item.historyRemaining !== undefined)
      row.append(" · ",SuperI18n.t(item.historyUnavailable ? "uiHistoryNotChecked" : "uiHistoryProbe",
        {count:item.historyRemaining ? "1+" : "0"}));
    if (item.readerRemaining===false) row.append(" · ",SuperI18n.t("uiReaderProbe"));
    return row;
  }));
}

let reportRevision = 0;
async function refreshReport() {
  const revision = ++reportRevision;
  const data = await chrome.storage.local.get(["lastClearTime", "lastClearReason", "lastClearTypeKeys", "lastClearTypes", "lastClearErrorAt", "activeCleanupReport", "cleanupReports","cleanupProbeState"]);
  const pending = Array.isArray(data.cleanupProbeState?.pending) ? data.cleanupProbeState.pending : [];
  if (revision !== reportRevision) return;
  const reports = (Array.isArray(data.cleanupReports) ? data.cleanupReports : [])
    .filter(report => report?.startedAt > Date.now() - 7 * 86400000 && Array.isArray(report.items));
  const latest = data.activeCleanupReport || reports.at(-1);
  const completed = latest?.status === "completed";
  const older = data.activeCleanupReport || completed ? reports : reports.slice(0, -1);
  $("latestCleanup").hidden = completed;
  $("cleanupHistory").hidden = !older.length;
  if (!older.length) $("cleanupHistory").open = false;
  $("cleanupHistoryItems").replaceChildren(...older.reverse().map(report => {
    const entry = document.createElement("details");
    const title = document.createElement("summary");
    const list = document.createElement("ul");
    title.textContent = `${cleanupTime(report)} · ${cleanupStatus(report.status)} · ${cleanupTrigger(report.trigger)}`;
    list.className = "cleanup-results";
    renderCleanupItems(list, report, pending);
    entry.append(title, list);
    return entry;
  }));
  $("reportItems").hidden = completed || !latest?.items.length;
  if (completed) {
    $("reportTitle").textContent = "";
    $("reportDetail").textContent = "";
    $("reportItems").replaceChildren();
    return;
  }
  if (latest) {
    const presentation = {partial: "warning", failed: "error", blocked: "error", unknown: "warning", running: "loading"};
    SuperAsyncState.applyStatePresentation($("reportState"), presentation[latest.status]);
    $("reportTitle").textContent = cleanupStatus(latest.status);
    $("reportDetail").textContent = `${cleanupTime(latest)} · ${cleanupTrigger(latest.trigger)}`;
    renderCleanupItems($("reportItems"), latest, pending);
    return;
  }
  if (data.lastClearErrorAt && (!data.lastClearTime || Date.parse(data.lastClearErrorAt) > Date.parse(data.lastClearTime))) {
    SuperAsyncState.applyStatePresentation($("reportState"), "error");
    $("reportTitle").textContent = SuperI18n.text("A última tentativa não foi concluída");
    $("reportDetail").textContent = SuperI18n.text("Confira as configurações. Uma limpeza automática pendente será tentada na próxima abertura.");
  } else if (data.lastClearTime) {
    SuperAsyncState.applyStatePresentation($("reportState"), "");
    const reason = {manual:SuperI18n.text("Manual"), exit:SuperI18n.text("Ao fechar"), startup:SuperI18n.text("Recuperação na abertura")}[data.lastClearReason] || SuperI18n.text("Automática");
    $("reportTitle").textContent = new Date(data.lastClearTime).toLocaleString(SuperI18n.locale);
    const labels = data.lastClearTypeKeys?.map(key => SuperI18n.text(LABELS[key])).filter(Boolean) || data.lastClearTypes?.map(value=>SuperI18n.text(value)) || [];
    $("reportDetail").textContent = `${reason} · ${labels.join(", ")}`;
  } else {
    SuperAsyncState.applyStatePresentation($("reportState"), "empty");
    $("reportTitle").textContent = SuperI18n.text("Nenhuma limpeza registrada");
    $("reportDetail").textContent = SuperI18n.text("Por padrão, somente o histórico será apagado.");
  }
}
function showPauseChoices(open) {
  const menu = $("pauseMenu");
  const toggle = $("pauseToggle");
  if (!open && menu.contains(document.activeElement)) toggle.focus();
  menu.inert = !open;
  menu.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
}
async function refreshPause() {
  const {paused, pauseUntil} = await chrome.storage.local.get(DEFAULTS);
  const active = paused && (!pauseUntil || Date.parse(pauseUntil) > Date.now());
  if (!active && $("pauseRow").contains(document.activeElement)) $("pauseToggle").focus();
  $("pauseRow").hidden = !active;
  $("pauseHelp").hidden = !active;
  $("pauseStatus").textContent = pauseUntil ? SuperI18n.t("uiPausedUntil",{time:new Date(pauseUntil).toLocaleString(SuperI18n.locale)}) : SuperI18n.text("Pausada até você retomar");
}
async function message(payload) {
  const response = await chrome.runtime.sendMessage(payload);
  if (!response?.ok) {
    const translated = {CleanupSettingsChanged: "uiCleanupSettingsChanged", CleanupFailed: "uiCleanupSeeReport"}[response?.error];
    throw Error(translated ? SuperI18n.t(translated) : response?.error || SuperI18n.text("O serviço de limpeza não respondeu."));
  }
  return response;
}
const loadedLists = {};
function updateHistoryHelp() {
  if (!loadedLists.history) return;
  const {mode, sites} = loadedLists.history;
  const days = Number($("historyDays").value);
  const retention = mode === "exclude" && days && sites.length;
  const help = $("historyPeriodHelp");
  help.hidden = !days || !sites.length;
  delete help.dataset.i18n;
  help.textContent = SuperI18n.t(retention ? "uiHistoryRetention" : "uiHistoryRecent", {days});
  const explanation = retention ? help.textContent : modeHelp(mode, sites.length);
  listElement("history", "listModeHelp").textContent = explanation;
  if (importType() === "history") $("importModeHelp").textContent = explanation;
  const domains = SuperI18n.t(sites.length === 1 ? "uiDomainsOne" : "uiDomainsMany", {count:sites.length});
  showCleanupScope("history", retention ? SuperI18n.t("uiHistoryRetentionScope", {days,domains}) : describeScope(mode, sites.length));
}
function describeScope(mode, count) {
  if (!count) return SuperI18n.t(mode === "include" ? "uiCleanupNone" : "uiCleanupPreviewAll");
  const domains = SuperI18n.t(count === 1 ? "uiDomainsOne" : "uiDomainsMany", {count});
  return SuperI18n.t(mode === "include" ? "uiCleanupOnly" : "uiCleanupAllExcept", {domains});
}
function showCleanupScope(type, scope) {
  const button = $(type + "Scope");
  const manage = SuperI18n.t("uiCleanupManageScope", {type: SuperI18n.text(LABELS[type])});
  button.hidden = false;
  button.textContent = scope;
  button.setAttribute("aria-label", scope + " · " + manage);
  button.title = manage;
}
// Search only the loaded list. Typing should neither read storage nor change the cleanup plan.
function renderSites(type) {
  if (!loadedLists[type]) return;
  const {mode, key, sites, mirror} = loadedLists[type];
  const form = listElement(type,"domainForm");
  form.querySelector("[data-domain-input]").disabled = mirror;
  form.querySelector("[data-domain-add]").disabled = mirror;
  const note = listElement(type,"mirrorNotice");
  note.hidden = !mirror;
  note.textContent = mirror ? SuperI18n.t("uiMirrorLocked") : "";
  const search = listElement(type, "domainSearch");
  const filter = search.value.trim().toLowerCase();
  search.hidden = !sites.length && !filter;
  const visible = filter ? sites.filter(domain => domain.includes(filter)) : sites;
  const list = listElement(type, "domainList");
  SuperDomainList.renderDomainList(list, visible.map(domain => ({domain})), {
    context: key, disabled:mirror,
    fallback: filter ? search : listElement(type, "domainInput"),
    removeLabel: domain => SuperI18n.t("uiRemoveDomain", {domain}),
    onRemove: handle(async (domain, remove) => {
      if (remove.hasAttribute("aria-disabled")) return;
      remove.setAttribute("aria-disabled", "true");
      try {
        await serializeMutation(async () => {
          const latest = await editableList(key);
          await chrome.storage.local.set({[key]:ClearRules.normalizeList(latest[key]).filter(site => site !== domain)});
        });
        await refreshList(type); await refreshPreview();
      } finally { remove.removeAttribute("aria-disabled"); }
      clearNotice(EXCEPTION_LISTS[type].tab);
    }, EXCEPTION_LISTS[type].tab),
  });
  listElement(type, "listCount").textContent = SuperI18n.t(filter ? "uiDomainResults" :
    sites.length === 1 ? "uiDomainsOne" : "uiDomainsMany", {count:visible.length, total:sites.length});
  const empty = listElement(type, "emptyList");
  empty.hidden = visible.length > 0;
  empty.textContent = SuperI18n.t(filter ? "uiDomainNoMatches" : "uiNodomainsinthislist5b710");
  const clear = listElement(type, "clearExclusions");
  clear.hidden = mirror || mode !== "exclude" || Boolean(filter);
  clear.disabled = !sites.length || clearingLists.has(type) || clear.hidden;
}
async function refreshList(type) {
  if (!type) { await Promise.all(Object.keys(EXCEPTION_LISTS).map(refreshList)); return; }
  const revision = listRevisions[type] = (listRevisions[type] || 0) + 1;
  try {
  const filter = ClearRules.SITE_FILTERS[type];
  const data = await chrome.storage.local.get({[filter.modeKey]:'exclude',[filter.excludeKey]:[],[filter.includeKey]:[],
    ["cleanupWatch:"+filter.excludeKey]:null,["cleanupWatch:"+filter.includeKey]:null});
  if (revision !== listRevisions[type] || pendingModes.has(type)) return;
  const mode = ClearRules.normalizeMode(data[filter.modeKey]);
  const {key} = filterTarget(type,mode);
  const sites = ClearRules.normalizeList(data[key]);
  currentModes[type] = mode;
  listElement(type,'listMode').value = mode;
  listElement(type,'listModeHelp').textContent = modeHelp(mode,sites.length);
  listElement(type,'listModeHelp').classList.toggle('ui-notice-warning',mode === 'include' && !sites.length);
  if (importType() === type) {
    $('importMode').value = mode;
    $('importModeHelp').textContent = modeHelp(mode,sites.length);
  }
  const search = listElement(type, 'domainSearch');
  if (loadedLists[type]?.key !== key) search.value = "";
  loadedLists[type] = {mode, key, sites, mirror:data["cleanupWatch:"+key]?.mirror === true};
  if (type === "history") updateHistoryHelp();
  else showCleanupScope(type, describeScope(mode, sites.length));
  renderSites(type);
  unavailableFilters.delete(type);
  listElement(type,'filterEditor').disabled = false;
  listElement(type,'filterRetry').hidden = true;
  if (importType() === type) $('importMode').disabled = false;
  } catch (error) {
    if (revision === listRevisions[type]) {
      unavailableFilters.add(type);
      showCleanupScope(type, SuperI18n.t('uiCleanupFilterUnavailable'));
      listElement(type,'filterEditor').disabled = true;
      listElement(type,'filterRetry').hidden = false;
      if (importType() === type) $('importMode').disabled = true;
      bookmarkImporter?.render();
    }
    throw error;
  }

}
async function editableList(key) {
  const data = await chrome.storage.local.get({[key]:[],["cleanupWatch:"+key]:null});
  if (data["cleanupWatch:"+key]?.mirror) throw Error(SuperI18n.t("uiMirrorLocked"));
  return data;
}
async function addDomains(values, type = "cookies", mode = currentModes[type]) {
  const {key} = filterTarget(type,mode);
  return serializeMutation(async () => {
    const data = await editableList(key);
    const before = ClearRules.normalizeList(data[key]);
    const after = ClearRules.normalizeList([...before, ...values]);
    await chrome.storage.local.set({[key]:after});
    return after.length - before.length;
  });
}
async function clearExclusions(type) {
  if (clearingLists.has(type) || pendingModes.has(type) || unavailableFilters.has(type) || currentModes[type] !== 'exclude') return;
  const filter = ClearRules.SITE_FILTERS[type];
  clearingLists.add(type);
  listElement(type,'clearExclusions').disabled = true;
  try {
    const before = await chrome.storage.local.get({[filter.excludeKey]:[]});
    const sites = ClearRules.normalizeList(before[filter.excludeKey]);
    if (!sites.length) return;
    const label = type === 'cookies' ? 'Cookies' : SuperI18n.t(type === 'history' ? 'uiHistorybea29' : type === 'cache' ? 'cache' : 'uiLocalstorage3d640');
    if (!await SuperConfirmation.confirmAction(document, SuperI18n.t('uiCleanupClearListConfirm',{type:label}),
      {locale:SuperI18n.locale,confirmLabel:SuperI18n.t('uiCleanupClearList')})) return;
    const cleared = await serializeMutation(async () => {
      const latest = await chrome.storage.local.get({[filter.modeKey]:'exclude',[filter.excludeKey]:[],["cleanupWatch:"+filter.excludeKey]:null});
      if (latest["cleanupWatch:"+filter.excludeKey]?.mirror) return false;
      if (ClearRules.normalizeMode(latest[filter.modeKey]) !== 'exclude' ||
          JSON.stringify(ClearRules.normalizeList(latest[filter.excludeKey])) !== JSON.stringify(sites)) return false;
      await chrome.storage.local.set({[filter.excludeKey]:[]});
      return true;
    });
    if (cleared) clearNotice(EXCEPTION_LISTS[type].tab);
    else notifyMessage("uiCleanupListChanged",undefined,"warning",EXCEPTION_LISTS[type].tab);
  } finally {
    clearingLists.delete(type);
    await refreshList(type);
    await refreshPreview();
  }
}
async function changeListMode(type, mode, tab) {
  if (pendingModes.has(type)) return;
  mode = ClearRules.normalizeMode(mode);
  const previous = currentModes[type];
  currentModes[type] = mode;
  pendingModes.add(type);
  modeNotices.delete(type);
  renderNotice();
  listRevisions[type] = (listRevisions[type] || 0) + 1;
  listElement(type,'filterEditor').disabled = true;
  $('importMode').disabled = true;
  bookmarkImporter?.render();
  try {
    await serializeMutation(() => chrome.storage.local.set({[ClearRules.SITE_FILTERS[type].modeKey]:mode}));
  } catch {
    currentModes[type] = previous;
    modeNotices.set(type, {
      kind:"error", key:"uiPopupSaveFailed",
      retry:handle(() => changeListMode(type, mode, tab), tab)
    });
  } finally {
    pendingModes.delete(type);
    renderNotice();
    await refreshList(type);
    await refreshPreview();
  }
  if (!modeNotices.has(type) && (tab !== "bookmarks" || importType() === type)) {
    clearNotice(tab);
  }
}
async function refreshPreview() {
  renderNotice();
  if (!pendingModes.has(importType())) await refreshList(importType());
  if (bookmarkImporter) await bookmarkImporter.refresh();
}
async function refreshLanguage(){
  SuperI18n.apply();renderNotice();
  if (globalThis.SuperModulesUI && !SuperModulesUI.isEnabled("cleanup")) return;
  bookmarkImporter?.render();
  await Promise.all([refreshReport(),refreshPause(),refreshList(),refreshPreview()]);
}
async function init() {
  await SuperI18n.ready;
  await globalThis.SuperModulesUI?.ready;
  let languageRefresh;
  const languageSave = draftSaver("language", async ({value}) => {
    await SuperPreferences.locale.set(value);
    await languageRefresh;
  }, "uiLanguage00943");
  const themeSave = draftSaver("theme", ({value}) => SuperPreferences.theme.set(value), "uiTheme6ae1b");
  $("language").addEventListener("change", event => languageSave.set({value:event.target.value}));
  SuperI18n.watch(() => {
    if (!languageSave.has("value")) $("language").value = SuperI18n.locale;
    languageRefresh = refreshLanguage().catch(showError);
  });
  $("language").value=SuperI18n.locale;
  const stopTheme = SuperPreferences.bindTheme(document.documentElement, theme => {
    if (!themeSave.has("value")) $("theme").value = theme;
  });
  window.addEventListener("pagehide", event => { if (!event.persisted) stopTheme(); });
  void initToolbarView().catch(showError);
  const {popupView:savedView} = await chrome.storage.local.get({popupView:null});
  if (CLEANUP_TABS.includes(savedView?.lastCleanupTab)) lastCleanupTab = savedView.lastCleanupTab;
  const section = new URLSearchParams(location.search).get("section");
  const direct = NAV_TABS.includes(section) ? section : location.hash.slice(1);
  const linked = NAV_TABS.includes(direct);
  if (section && $("settingsSearch")) {
    const handoff = new URLSearchParams(location.search).get("handoff");
    if (section === "sync" && location.hash === "#/new" && handoff) $("syncApp").dataset.handoff = handoff;
    // Consume the launch target once so reloading follows the latest selection.
    history.replaceState(history.state, "", location.pathname + location.hash);
  }
  activateTab(linked ? direct : savedView?.tab, linked && !!section);
  $("openOptions")?.addEventListener("click", updateOptionsLink);
  window.addEventListener("hashchange", updateOptionsLink);
  $("theme").addEventListener("change", event => themeSave.set({value:event.target.value}));
  document.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => activateTab(button.dataset.tab)));
  $("section-cleanup").addEventListener("click", () => activateTab(lastCleanupTab));
  if (globalThis.SuperModulesUI && !SuperModulesUI.isEnabled("cleanup")) return;
  const cleanupSave = draftSaver("cleanup", patch => serializeMutation(() => chrome.storage.local.set(patch)));
  const initialChanges = {};
  const remember = (changes, area) => {
    if (area === "local") Object.assign(initialChanges, changes);
  };
  chrome.storage.onChanged.addListener(remember);
  const settings = await chrome.storage.local.get({...DEFAULTS, cleanupNotifications:true})
    .finally(() => chrome.storage.onChanged.removeListener(remember));
  for (const key of [...TOGGLES, "cleanupNotifications", "historyDays"]) {
    if (initialChanges[key]) settings[key] = initialChanges[key].newValue ?? DEFAULTS[key];
  }
  for (const key of TOGGLES) $(key).checked = settings[key] === true;
  const historyDays = $("historyDays");
  historyDays.value = String(ClearRules.historyPeriod(settings.historyDays));
  historyDays.addEventListener("change", () => {
    if (!ClearRules.historyPeriods.map(String).includes(historyDays.value)) return;
    cleanupSave.set({historyDays:Number(historyDays.value)});
    updateHistoryHelp();
  });
  const cleanupNotifications = $("cleanupNotifications");
  const notificationRetry = $("cleanupNotificationRetry");
  cleanupNotifications.checked = settings.cleanupNotifications !== false;
  let notificationRevision = 0, notificationPending = false;
  let notificationState;
  function renderNotification(state = notificationState) {
    notificationState = state;
    if (!state) return $("notificationStatus").replaceChildren();
    const key = "uiCleanupNotificationsFailed";
    SuperAsyncState.renderAsyncState($("notificationStatus"), {kind:state, text:SuperI18n.t(key)});
  }
  SuperI18n.watch(() => renderNotification());
  function saveNotificationPreference() {
    const revision = ++notificationRevision;
    const value = cleanupNotifications.checked;
    notificationPending = true;
    notificationRetry.hidden = true;
    renderNotification(null);
    return serializeMutation(() => message({action:"setCleanupNotifications", value})).then(() => {
      if (revision !== notificationRevision) return;
      notificationPending = false;
      renderNotification(null);
    }, () => {
      if (revision !== notificationRevision) return;
      notificationRetry.hidden = false;
      renderNotification("error");
    });
  }
  cleanupNotifications.addEventListener("change", saveNotificationPreference);
  notificationRetry.addEventListener("click", saveNotificationPreference);
  refreshPresets();
  for (const key of TOGGLES) $(key).addEventListener("change", handle(async () => {
    const value = $(key).checked;
    if (value && deepFields.includes(key) && !await SuperConfirmation.confirmAction(document,
      SuperI18n.t(key === "clearReaderCache" ? "uiDeepReaderConfirm" : "uiDeepConfirm",
        {type:SuperI18n.t("uiDeep"+key.slice(5))}))) {
      $(key).checked = false; return;
    }
    if (key === "clearCookies" && value && !await SuperConfirmation.confirmAction(document, SuperI18n.text("Apagar cookies pode desconectar suas contas. Cada lista de exceções protege apenas o tipo correspondente. Ativar exclusão de cookies?"))) {
      $(key).checked = false; return;
    }
    if ($(key).checked !== value) return;
    cleanupSave.set({[key]:value});
    refreshPresets();
  }));
  document.querySelectorAll("[data-preset]").forEach(button => button.addEventListener("click", handle(async () => {
    const preset = PRESETS[button.dataset.preset];
    if (preset.clearCookies && !await SuperConfirmation.confirmAction(document, SuperI18n.t("uiStrongmodeclearsallselectable60bf4"))) return;
    cleanupSave.set(preset);
    Object.entries(preset).forEach(([key, value]) => { $(key).checked = value; });
    refreshPresets();
  })));
  $("pauseToggle").addEventListener("click", () => showPauseChoices($("pauseMenu").hidden));
  $("pauseMenu").addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    showPauseChoices(false);
  });
  document.querySelectorAll("[data-duration]").forEach(button => button.addEventListener("click", handle(async () => {
    let duration = Number(button.dataset.duration);
    if (button.dataset.duration === "today") {
      const now = new Date();
      duration = Math.max(1, Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate()+1) - now) / 60000));
    }
    await message({action:"pause", duration});
    showPauseChoices(false);
    await refreshPause();
  })));
  $("resume").addEventListener("click", handle(async () => { await message({action:"resume"}); await refreshPause(); }));
  for (const type of Object.keys(EXCEPTION_LISTS)) {
    const {tab} = EXCEPTION_LISTS[type];
    $(type + "Scope").addEventListener("click", () => {
      activateTab(tab);
      listElement(type, unavailableFilters.has(type) ? "filterRetry" : "listMode").focus();
    });
    const search = listElement(type, "domainSearch");
    search.addEventListener("input", () => renderSites(type));
    search.addEventListener("keydown", event => {
      if (event.key === "Enter") event.preventDefault();
    });
    listElement(type,'clearExclusions').addEventListener('click',handle(() => clearExclusions(type), tab));
    listElement(type,'filterRetry').addEventListener('click',handle(async () => {
      await refreshList(type); await refreshPreview();
      clearNotice(tab);
    }, tab));
    listElement(type,'listMode').addEventListener('change',handle(event => changeListMode(type, event.target.value, tab), tab));
    const input = listElement(type, "domainInput");
    input.addEventListener("input", () => {
      if (lastNotice?.field !== input) return;
      lastNotice = undefined;
      renderNotice();
    });
    domainEditors.push(SuperDomainEditor.bindDomainEditor(listElement(type,"domainForm"), {
      normalize: ClearRules.normalizeDomain,
      onError: (error, field) => showError(error, tab, field),
      async onAdd(domain) {
        const previousKey = filterTarget(type).key;
        const count = await addDomains([domain], type);
        if (previousKey === filterTarget(type).key && !domain.includes(search.value.trim().toLowerCase())) search.value = "";
        await refreshList(type); await refreshPreview();
        if (count) clearNotice(tab);
        else notifyMessage("uiThisdomainisalreadyin3da47", undefined, "warning", tab);
      },
    }));
    listElement(type,"goImport").addEventListener("click", handle(async () => {
      $("importTarget").value = type;
      $("importAll").checked = false;
      $("importStrategy").value = loadedLists[type]?.mirror ? "mirror" : "add";
      activateTab("bookmarks");
      await refreshPreview();
    }, "bookmarks"));
  }
  const watchKey = () => "cleanupWatch:" + scopeTarget(importScope()).key;
  const watchNames = ClearRules.watchKeys;
  const watches = await chrome.storage.local.get(watchNames);
  const watchSave = draftSaver("bookmarkWatch", patch => serializeMutation(async () => {
    const saved = {};
    const folders = Object.values(patch).some(Boolean)
      ? ClearRules.bookmarkFolders(await chrome.bookmarks.getTree(), true) : [];
    for (const [name, choice] of Object.entries(patch)) {
      if (!choice) { saved[name] = null; continue; }
      const folder = folders.find(item => item.id === choice.id);
      if (!folder) throw Error("Folder unavailable");
      saved[name] = {...choice, label: folder.label, route: folder.route,
        seen: ClearRules.bookmarkDomains(folder.node, choice.recursive).domains};
    }
    await chrome.storage.local.set(saved);
    Object.assign(watches, saved);
  }));
  let linking = false;
  const t = (key,values) => SuperI18n.t(key,values);
  const linkTitle = () => importAll() ? t(mirrorImport() ? "uiMirrorAll" : "uiLinkAll") : t("uiImportMirror");
  function watchDescription(watch) {
    if (!watch) return t("uiLinkNone");
    return [watch.label, t(watch.recursive ? "uiWatchRecursive" : "uiWatchDirect"),
      watch.missing ? t("uiWatchMissing") : ""].filter(Boolean).join(" · ");
  }
  function renderWatch(state) {
    const key = watchKey();
    const watch = watchSave.has(key) ? watchSave.values()[key] : watches[key];
    const input = $("bookmarkWatch");
    const all = importAll(), mirror = mirrorImport();
    const targets = destinationsForImport();
    const busy = linking || state.busy;
    $("importStrategyHelp").textContent = t(mirror ? "uiImportMirrorHelp" : "uiImportAddHelp");
    $("importAllHelp").hidden = !all;
    $("importBookmarks").hidden = all || mirror || Boolean(watch?.mirror);
    $("linkFolder").hidden = !(all || mirror) || !state.folder;
    $("linkFolder").textContent = linkTitle();
    $("linkFolder").disabled = busy || Boolean(state.error) || targets.some(({type}) =>
      pendingModes.has(type) || unavailableFilters.has(type) || modeNotices.has(type));
    $("unlinkAll").hidden = !all || !targets.some(({key}) => watches["cleanupWatch:"+key]);
    $("unlinkAll").disabled = busy;
    $("linkStatus").hidden = !all;
    $("linkStatus").textContent = all ? targets.map(({key,label,type,mode}) => {
      const linked = watches["cleanupWatch:"+key];
      const method = linked ? t(linked.mirror ? "uiImportMirror" : "uiImportAdd") + " · " : "";
      const inactive = currentModes[type] !== mode ? " ("+t("uiLinkInactive")+")" : "";
      return label + inactive + " · " + method + watchDescription(linked);
    }).join("\n") : "";
    $("bookmarkWatchGroup").hidden = all || (!watch && (!state.folder || mirror));
    $("watchLabel").textContent = t(watch?.mirror ? "uiWatchMirror" : "uiWatchDomains");
    input.checked = Boolean(watch);
    input.disabled = linking || pendingModes.has(importType()) || unavailableFilters.has(importType()) ||
      (!watch && (state.busy || Boolean(state.error) || !state.folder));
    $("bookmarkWatchFolder").textContent = watch ? watchDescription(watch) : "";
  }
  async function linkLists(unlink) {
    if (linking) return;
    const scope = importScope(), targets = destinationsForImport();
    const {folder,recursive,folders} = bookmarkImporter.state;
    const selected = folders?.find(item => item.id === folder);
    const mirror = mirrorImport();
    const changed = () => Error(t("uiLinkChanged"));
    const readPlan = async () => {
      const saved = await chrome.storage.local.get(targets.flatMap(({key,modeKey}) => [key,modeKey,"cleanupWatch:"+key]));
      const patch = {}, details = [], lines = [];
      let source, domains;
      if (!unlink) {
        source = ClearRules.bookmarkFolders(await chrome.bookmarks.getTree(),true).find(item=>item.id === folder);
        if (!source || !selected || JSON.stringify(source.route) !== JSON.stringify(selected.route)) throw changed();
        domains = ClearRules.bookmarkDomains(source.node,recursive).domains;
        if (JSON.stringify(domains) !== JSON.stringify(ClearRules.bookmarkDomains(selected.node,recursive).domains)) throw changed();
        lines.push(source.label + " · " + t(recursive ? "uiWatchRecursive" : "uiWatchDirect"));
      }
      lines.push(t(targets[0].mode === "include" ? "uiCleanupInclude" : "uiCleanupExclude"));
      const members = new Set(domains);
      for (const {type,key,label,modeKey,mode} of targets) {
        const name = "cleanupWatch:"+key;
        const active = ClearRules.normalizeMode(saved[modeKey]);
        if (type === importType() && active !== mode) throw changed();
        const title = label + (active !== mode ? " ("+t("uiLinkInactive")+")" : "");
        if (unlink) {
          if (saved[name]) {
            lines.push(title + " · " + watchDescription(saved[name]));
            patch[name] = null;
          }
          continue;
        }
        const before = ClearRules.normalizeList(saved[key] === undefined ? [] : saved[key]);
        const removed = mirror ? before.filter(site => !members.has(site)) : [];
        patch[key] = mirror ? domains : ClearRules.normalizeList([...before,...domains]);
        patch[name] = {id:folder,label:source.label,route:source.route,recursive,seen:domains,...(mirror ? {mirror:true} : {})};
        lines.push(t("uiLinkImpact",{type:title,before:before.length,after:patch[key].length}));
        if (removed.length) details.push({summary:t("uiLinkRemoved",{type:label,count:removed.length}),items:removed});
      }
      if (unlink) lines.push(t("uiUnlinkHelp"));
      else {
        if (targets.some(({key}) => saved["cleanupWatch:"+key])) lines.push(t("uiLinkReplace"));
        if (targets[0].mode === "include") lines.push(t("uiLinkInclusionRisk"));
        else if (mirror) lines.push(t("uiLinkExclusionRisk"));
      }
      return {saved,patch,details,lines};
    };
    linking = true;
    bookmarkImporter.render();
    try {
      await watchSave.flush();
      if (watchSave.failed) return;
      const plan = await readPlan();
      const label = unlink ? t("uiUnlinkAll") : linkTitle();
      if (scope !== importScope() || !Object.keys(plan.patch).length) return;
      if (!await SuperConfirmation.confirmAction(document,plan.lines.join("\n"),{
        title:label,confirmLabel:label,details:plan.details,locale:SuperI18n.locale
      })) return;
      await serializeMutation(async () => {
        const latest = await readPlan();
        if (scope !== importScope() || JSON.stringify(latest.saved) !== JSON.stringify(plan.saved) ||
            JSON.stringify(latest.patch) !== JSON.stringify(plan.patch)) throw changed();
        await chrome.storage.local.set(latest.patch);
        for (const key of watchNames) if (Object.hasOwn(latest.patch,key)) watches[key] = latest.patch[key];
      });
      await refreshList();
      await bookmarkImporter.refresh();
      clearNotice("bookmarks");
    } finally {
      linking = false;
      bookmarkImporter.render();
    }
  }
  $("linkFolder").addEventListener("click",handle(()=>linkLists(false),"bookmarks"));
  $("unlinkAll").addEventListener("click",handle(()=>linkLists(true),"bookmarks"));
  $("bookmarkWatch").addEventListener("change", event => {
    const {folders,folder,recursive} = bookmarkImporter.state;
    const selected = folders?.find(item => item.id === folder);
    const choice = event.target.checked && selected ? {id:folder, label:selected.label, recursive} : null;
    void watchSave.set({[watchKey()]:choice}).then(() => bookmarkImporter.render());
    renderWatch(bookmarkImporter.state);
  });
  bookmarkImporter = SuperBookmarkImporter.createBookmarkImporter({
    onRender: renderWatch,
    browser: chrome, locale: () => SuperI18n.locale, normalize: ClearRules.normalizeDomain,
    scope: importScope,
    disabled: () => linking || pendingModes.has(importType()) || unavailableFilters.has(importType()),
    async existing(scope) {
      const keys = importAll() ? destinationsForImport().map(target=>target.key) : [scopeTarget(scope).key];
      const saved = await chrome.storage.local.get(Object.fromEntries(keys.map(key=>[key,[]])));
      const lists = keys.map(key=>new Set(ClearRules.normalizeList(saved[key])));
      return [...lists[0]].filter(domain=>lists.every(list=>list.has(domain)));
    },
    async import(domains, scope) {
      if (importAll() || mirrorImport()) return;
      const {type,mode} = scopeTarget(scope);
      await addDomains(domains, type,mode);
      await refreshList();
      clearNotice("bookmarks");
    },
  });
  bookmarkImporter.attach(document.querySelector("#panel-bookmarks [data-bookmark-importer]"));
  $('importMode').addEventListener('change',handle(event => changeListMode(importType(), event.target.value, "bookmarks"), "bookmarks"));
  for (const id of ["importTarget","importStrategy","importAll"])
    $(id).addEventListener("change", handle(refreshPreview, "bookmarks"));
  window.addEventListener("pagehide", event => {
    if (event.persisted) return;
    bookmarkImporter.dispose();
    domainEditors.forEach(dispose => dispose());
  });
  $("clearNow").addEventListener("click", handle(async () => {
    await cleanupSave.flush();
    await mutationQueue;
    if (cleanupSave.failed) {
      $("cleanupSave").querySelector("button")?.focus();
      return;
    }
    if (modeNotices.size) {
      const [type] = modeNotices.keys();
      activateTab(EXCEPTION_LISTS[type].tab);
      $("error").querySelector("button")?.focus();
      return;
    }
    const snapshot = await chrome.storage.local.get(DEFAULTS);
    if (![...cleanupFields,...deepFields].some(key => snapshot[key] === true)) {
      notify(SuperI18n.text("Escolha pelo menos um tipo de dado na aba Limpeza."), "error"); return;
    }
    const steps = ClearRules.cleanupSteps(snapshot);
    if (!steps.length) {notifyMessage("uiCleanupNoTargets", undefined, "warning"); return;}
    const details = [];
    const description = steps.map(({type, options}) => {
      const label = SuperI18n.text(LABELS[type]);
      if (type === "readerCache") return label + " · " + SuperI18n.t("uiDeepReaderScope");
      const period = type === "history" ? " · " + SuperI18n.t(
        options.historyDays === 7 ? "uiHistoryWeek" : options.historyDays === 14 ? "uiHistoryTwoWeeks" : options.historyDays === 28 ? "uiHistoryFourWeeks" : "uiHistoryAll"
      ) : "";
      const origins = options.origins || options.excludeOrigins;
      if (!origins) return label + period + " · " + SuperI18n.t("uiCleanupPreviewAll");
      const mode = options.origins ? "include" : "exclude";
      const count = ClearRules.deepTypes.includes(type) ? new Set(origins.map(origin=>new URL(origin).host)).size :
        ClearRules.normalizeList(snapshot[filterTarget(type, mode).key]).length;
      details.push({
        summary: SuperI18n.t("uiCleanupSeeOrigins", {type:label, count:origins.length}),
        items: origins
      });
      if (options.historyDays && mode === "exclude")
        return label + " · " + SuperI18n.t("uiHistoryRetention", {days:options.historyDays});
      const note = options.historyDays ? "\n" + SuperI18n.t("uiHistoryRecent") : "";
      return label + period + " · " + describeScope(mode, count) + note;
    });
    if (steps.some(step => step.type === "cookies")) description.push(SuperI18n.t("uiCleanupConfirm"));
    if (steps.some(step => ClearRules.deepTypes.includes(step.type))) description.push(SuperI18n.t("uiDeepRisk"));
    if (!await SuperConfirmation.confirmAction(document, description.join("\n\n"), {
      details, title: SuperI18n.t("uiCleanupPreviewTitle"), confirmLabel: SuperI18n.t("uiClearnow139b3")
    })) return;
    $("clearNow").disabled = true;
    notify(SuperI18n.text("Limpando…"), "loading");
    try {
      const response = await message({action:"clearNow", settings:snapshot, expectedPlan:ClearRules.cleanupPlanToken(steps)});
      if (!response.cleared) throw new Error(SuperI18n.text("A limpeza não foi executada."));
      clearNotice();
    } finally { $("clearNow").disabled = false; await refreshReport(); }
  }));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const name of watchNames) if (changes[name]) {
      watches[name] = changes[name].newValue;
      if (name === watchKey() || importAll()) renderWatch(bookmarkImporter.state);
    }
    for (const key of TOGGLES) if (changes[key] && !cleanupSave.has(key)) {
      $(key).checked = changes[key].newValue ?? DEFAULTS[key];
    }
    if (TOGGLES.some(key => changes[key])) refreshPresets();
    if (changes.historyDays && !cleanupSave.has("historyDays")) {
      historyDays.value = String(ClearRules.historyPeriod(changes.historyDays.newValue ?? DEFAULTS.historyDays));
      updateHistoryHelp();
    }
    if (changes.cleanupNotifications && !notificationPending) cleanupNotifications.checked = changes.cleanupNotifications.newValue !== false;
    for (const type of Object.keys(EXCEPTION_LISTS)) if (Object.values(ClearRules.SITE_FILTERS[type]).some(key => changes[key] || changes["cleanupWatch:"+key])) {
      const selectedImport = importType() === type || importAll();
      const tab = selectedImport && document.body.dataset.activeTab === "bookmarks" ? "bookmarks" : EXCEPTION_LISTS[type].tab;
      refreshList(type).then(() => selectedImport && bookmarkImporter.refresh()).catch(error => showError(error, tab));
    }
    const probes = changes.cleanupProbeState;
    if (changes.lastClearTime || changes.lastClearErrorAt || changes.activeCleanupReport || changes.cleanupReports ||
        probes && probes.oldValue?.pending?.length !== probes.newValue?.pending?.length) refreshReport().catch(showError);
    if (changes.paused || changes.pauseUntil) refreshPause().catch(showError);
  });
  await refreshReport(); await refreshPause(); await refreshList(); bookmarkImporter.render();
}
init().catch(showError);
