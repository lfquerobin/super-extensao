// Worker da limpeza. Somente o host decide se os eventos deste módulo estão ativos.
const SuperCleanup = (() => {
  "use strict";
  const local = chrome.storage.local;
  const moduleKey = SuperModules.key("cleanup");
  const categories = {
    history: "browsingHistory",
    cache: "cache",
    cookies: "cookies",
    downloads: "downloadHistory",
    formData: "formData",
    localStorage: "localStorage",
    indexedDB: "uiDeepIndexedDB",
    cacheStorage: "uiDeepCacheStorage",
    serviceWorkers: "uiDeepServiceWorkers",
    fileSystems: "uiDeepFileSystems",
    readerCache: "uiDeepReader",
  };
  const flag = (type) => "clear" + type[0].toUpperCase() + type.slice(1);
  const selection = Object.fromEntries(
    Object.keys(categories).map((type) => [flag(type), type === "history"])
  );
  const sessionFields = { pendingSession: null, pendingClear: false, lastExitTime: null };
  const DEFAULT_SETTINGS = {
    ...ClearRules.filterDefaults(),
    ...selection,
    ...sessionFields,
    theme: SuperPreferences.theme.defaultValue,
    enabled: true,
    paused: false,
    pauseUntil: null,
    installDate: null,
    completedCleanupSession: null,
    pendingClearNotification: null,
    cleanupProbeState: null,
    lastClearTime: null,
    lastClearTypes: [],
    lastClearTypeKeys: [],
    lastClearErrorAt: null,
    successfulClearCount: 0,
    firstSuccessfulClearAt: null,
    lastSuccessfulClearAt: null,
  };
  function getTypeLabels() {
    return Object.fromEntries(Object.entries(categories).map(([type, key]) => [type, SuperI18n.t(key)]));
  }
  let clearQueue = Promise.resolve();
  let notificationPreferenceQueue = Promise.resolve();
  const makeUniqueId = (prefix) => prefix + "-" + crypto.randomUUID();

  function normalizeManualSettings(snapshot) {
    if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) return null;
    // Installation defaults are not consent. Legacy popups can omit newer
    // types, but only an explicit boolean may select a type for deletion.
    const keys = Object.keys(selection);
    const provided = keys.filter(key => Object.hasOwn(snapshot, key));
    if (!provided.length || provided.some(key => typeof snapshot[key] !== "boolean")) return null;
    return {
      ...(snapshot.historyDays === undefined ? {} : {historyDays:snapshot.historyDays}),
      ...Object.fromEntries(keys.map(key => [key, Object.hasOwn(snapshot, key) && snapshot[key]])),
      ...Object.fromEntries(
        Object.values(ClearRules.SITE_FILTERS).flatMap((filter) => [
          ...[filter.excludeKey, filter.includeKey]
            .filter((key) => snapshot[key] !== undefined)
            .map((key) => [key, ClearRules.normalizeList(snapshot[key])]),
          ...(snapshot[filter.modeKey] === undefined
            ? []
            : [[filter.modeKey, ClearRules.normalizeMode(snapshot[filter.modeKey])]]),
        ])
      ),
    };
  }

  const CLEANUP_REPORT_LIMIT = 20;
  const CLEANUP_REPORT_AGE = 7 * 24 * 60 * 60 * 1000;
  const CLEANUP_REPORT_ALARM = "cleanup-report-expiration";

  function removeLegacyReportFields(report) {
    if (!Object.hasOwn(report, "protectedServices") && !Object.hasOwn(report, "loginChecks")) return report;
    const { protectedServices, loginChecks, ...result } = report;
    return result;
  }

  function pruneCleanupReports(value) {
    const cutoff = Date.now() - CLEANUP_REPORT_AGE;
    return (Array.isArray(value) ? value : [])
      .filter((report) => typeof report?.id === "string" && report.startedAt > cutoff)
      .slice(-CLEANUP_REPORT_LIMIT)
      .map(removeLegacyReportFields);
  }

  async function scheduleCleanupRetention(reports) {
    try {
      if (!reports.length) await chrome.alarms.clear(CLEANUP_REPORT_ALARM);
      else
        await chrome.alarms.create(CLEANUP_REPORT_ALARM, {
          when: Math.min(...reports.map((report) => report.startedAt)) + CLEANUP_REPORT_AGE,
        });
    } catch {
      /* Cleanup and worker startup also prune expired entries. */
    }
  }

  async function finishCleanupReport(report, reports, update = {}) {
    const history = pruneCleanupReports([...reports, report]);
    await local.set({ cleanupReports: history, activeCleanupReport: null, ...update });
    if (report.trigger !== "manual" && ["partial", "failed", "blocked"].includes(report.status))
      void notifyCleanupError(report.id);
    await scheduleCleanupRetention(history);
  }

  async function reconcileCleanupReports() {
    const { cleanupReports, activeCleanupReport } = await local.get({
      cleanupReports: [],
      activeCleanupReport: null,
    });
    const history = pruneCleanupReports(cleanupReports);
    if (activeCleanupReport?.status === "running" && Array.isArray(activeCleanupReport.items)) {
      const report = {
        ...activeCleanupReport,
        status: "unknown",
        finishedAt: Date.now(),
        items: activeCleanupReport.items.map((item) =>
          item.status === "running" ? { ...item, status: "unknown" } : item
        ),
      };
      await finishCleanupReport(report, history);
      return pruneCleanupReports([...history, report]);
    }
    if (
      !Array.isArray(cleanupReports) ||
      history.length !== cleanupReports.length ||
      history.some((report, index) => report !== cleanupReports[index])
    )
      await local.set({ cleanupReports: history });
    await scheduleCleanupRetention(history);
    return history;
  }

  async function removeHistory(options, startedAt, check, onDeleted) {
    const history = chrome.history;
    const cutoff = startedAt - options.historyDays * 86400000;
    const scoped = options.origins || options.excludeOrigins;
    if (!scoped) return history.deleteRange({startTime:0,endTime:cutoff});

    // search() defaults to only 100 entries from the last day. Obtain a
    // complete snapshot before deleting, without persisting URLs in reports.
    let rows;
    for (let maxResults = 4096; ; maxResults *= 2) {
      rows = await history.search({text:"",startTime:0,maxResults});
      if (rows.length < maxResults) break;
      if (maxResults >= 1048576) throw Error("HistorySearchIncomplete");
    }
    const origins = new Set(scoped);
    const ageFilteredUrls = options.origins && options.historyDays;
    const urls = new Set();
    for (const row of rows) {
      if (!row.url || (ageFilteredUrls && !(Number.isFinite(row.lastVisitTime) && row.lastVisitTime < cutoff))) continue;
      let page;
      try { page = new URL(row.url); } catch { continue; }
      if (!["http:","https:"].includes(page.protocol)) continue;
      if (origins.has(page.origin) === Boolean(options.origins)) urls.add(row.url);
    }
    const targets = [...urls];
    for (let i = 0; i < targets.length; i += 16) {
      const batch = targets.slice(i,i+16);
      await check();
      // deleteUrl removes every visit. Skip mixed-age URLs and recheck
      // visits added while the search or previous batches were running.
      const eligible = ageFilteredUrls ? await Promise.all(batch.map(async url => {
        const visits = await history.getVisits({url});
        return visits.length && visits.every(v => Number.isFinite(v.visitTime) && v.visitTime < cutoff);
      })) : null;
      if (eligible) await check();
      const results = await Promise.allSettled(batch.map(async (url,index) => {
        if (eligible && !eligible[index]) return;
        await history.deleteUrl({url});
        onDeleted();
      }));
      if (results.some(result => result.status === "rejected")) throw Error("HistoryCleanupFailed");
    }
    // Outside the retention list every visit expires. All older visits
    // expire too, even on listed URLs that also have recent visits.
    if (options.excludeOrigins && options.historyDays) {
      await check();
      await history.deleteRange({startTime:0,endTime:cutoff});
    }
  }

  const readerCache = "bookmark-map-public-v1";
  async function removeCleanupStep({ type, options }, startedAt, check, onDeleted) {
    if (type === "readerCache") {
      if (await caches.delete(readerCache)) onDeleted();
      if (await caches.has(readerCache)) throw Error("ReaderCacheRemains");
      return;
    }
    if (type === "history" && options.historyDays !== undefined) return removeHistory(options,startedAt,check,onDeleted);
    const data = chrome.browsingData;
    return type === "cookies" ? data.removeCookies(options) : data.remove(options, { [type]: true });
  }

  // Runs in the isolated world of an already open top-level page. Never
  // return database names, file names, cache entries, or page contents.
  async function probeStorage(origin, types) {
    if (location.origin !== origin) return {};
    const results = {};
    await Promise.all(types.map(async type => {
      try {
        if (type === "indexedDB") results[type] = (await indexedDB.databases()).length > 0;
        if (type === "cacheStorage") results[type] = (await caches.keys()).length > 0;
        if (type === "serviceWorkers") results[type] = (await navigator.serviceWorker.getRegistrations()).length > 0;
        if (type === "fileSystems") {
          const root = await navigator.storage.getDirectory();
          results[type] = !(await root.keys().next()).done;
        }
      } catch { /* An unavailable API is not evidence of an empty store. */ }
    }));
    return results;
  }

  const probeBatchSize = 25;
  async function inProbeBatches(entries, action) {
    let batch = [];
    for (const entry of entries) {
      batch.push(entry);
      if (batch.length === probeBatchSize) {
        await Promise.all(batch.map(action));
        batch = [];
      }
    }
    if (batch.length) await Promise.all(batch.map(action));
  }
  const probeAlarm = "cleanup-probe-expiration";
  const probeKeys = ["enabled","paused",...ClearRules.deepTypes.map(flag),...Object.keys(ClearRules.filterDefaults())];
  const probeDefaults = Object.fromEntries(probeKeys.map(key=>[key,DEFAULT_SETTINGS[key]]));
  let observeVisits = false;
  async function token(salt, origin) {
    const bytes = new TextEncoder().encode(salt + "|" + origin);
    const hash = await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
  }
  function probeTargets(tabs, options) {
    const included = options.origins && new Set(options.origins);
    const excluded = new Set(options.excludeOrigins);
    const targets = new Map();
    for (const tab of tabs) {
      if (!tab.id || tab.incognito || tab.discarded || !/^https?:\/\//.test(tab.url)) continue;
      const origin = new URL(tab.url).origin;
      if (included && !included.has(origin) || excluded.has(origin)) continue;
      targets.set(origin,tab.id);
    }
    return targets;
  }
  async function loadProbes(saved, steps) {
    const deep = steps.filter(step=>ClearRules.deepTypes.includes(step.type));
    if (!deep.length) return null;
    const salt = typeof saved?.salt==="string" ? saved.salt : crypto.randomUUID();
    const scope = await token(salt,JSON.stringify([deep.map(step=>step.type),deep[0].options]));
    const valid = list => saved?.scope===scope && Array.isArray(list) ?
      list.filter(entry=>Number.isFinite(entry?.at) && entry.at>Date.now()-CLEANUP_REPORT_AGE &&
        /^[0-9a-f]{64}$/.test(entry.key)) : [];
    return {salt,scope,recent:valid(saved?.recent),pending:valid(saved?.pending)};
  }
  async function scheduleProbes(state) {
    let oldest = Infinity;
    if (state) for (const list of [state.recent,state.pending])
      for (const entry of list) oldest = Math.min(oldest,entry.at);
    if (!Number.isFinite(oldest)) return chrome.alarms.clear(probeAlarm);
    await chrome.alarms.create(probeAlarm,{when:oldest+CLEANUP_REPORT_AGE});
  }
  async function readProbe(tabId,origin,types) {
    let timeout;
    try {
      const frames = await Promise.race([
        chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:probeStorage,args:[origin,types]}),
        new Promise(resolve=>{timeout=setTimeout(resolve,2000);})
      ]);
      return frames?.[0]?.result || {};
    } catch { return {}; }
    finally { clearTimeout(timeout); }
  }
  // Serialized with removal and report pruning. A revisit never deletes data.
  async function observe(tabs) {
    const refresh = !tabs;
    const settings = await local.get({...probeDefaults,cleanupProbeState:null});
    const steps = settings.enabled===true && !settings.paused ? ClearRules.cleanupSteps(settings) : [];
    const deep = steps.find(step=>ClearRules.deepTypes.includes(step.type));
    observeVisits = Boolean(deep);
    const state = await loadProbes(settings.cleanupProbeState,steps);
    if (!state) {
      if (settings.cleanupProbeState) {
        await local.set({cleanupProbeState:null});
        await scheduleProbes(null);
      }
      return;
    }
    if (!tabs) tabs = await chrome.tabs.query({url:["http://*/*","https://*/*"]}).catch(()=>[]);
    const targets = probeTargets(tabs,deep.options);
    const recent = new Map(state.recent.map(entry=>[entry.key,entry]));
    const pendingByKey = new Map(state.pending.map(entry=>[entry.key,entry]));
    const visits = [];
    let reports;
    await inProbeBatches(targets,async ([origin,id])=>{
      const key = await token(state.salt,origin);
      const pending = pendingByKey.get(key);
      if (pending) visits.push({pending,origin,id});
      // URL and load completion often arrive together. Avoid writing twice.
      if (!(recent.get(key)?.at>Date.now()-30000)) recent.set(key,{key,at:Date.now()});
    });
    if (visits.length) {
      reports = pruneCleanupReports((await local.get({cleanupReports:[]})).cleanupReports);
      await inProbeBatches(visits,async ({pending,origin,id})=>{
        const report = reports.find(row=>row.id===pending.id);
        const types = ClearRules.deepTypes.filter(type=>Array.isArray(pending.types) &&
          pending.types.includes(type) && report?.items?.some(item=>item.type===type && item.deferred));
        const result = types.length ? await readProbe(id,origin,types) : {};
        pending.types = types.filter(type=>{
          if (typeof result[type]!=="boolean") return true;
          const item = report.items.find(row=>row.type===type);
          item.revisited = (item.revisited || 0)+1;
          if (result[type]) item.foundLater = (item.foundLater || 0)+1;
          return false;
        });
      });
    }
    state.recent = [...recent.values()];
    state.pending = state.pending.filter(entry=>entry.types?.length);
    if (!SuperModuleHost.isEnabled("cleanup")) return;
    if (!refresh && tabs.length && !reports && JSON.stringify(settings.cleanupProbeState)===JSON.stringify(state)) return;
    await local.set({cleanupProbeState:state,...(reports ? {cleanupReports:reports} : {})});
    await scheduleProbes(state);
  }

  async function verifyStorage(steps, items, settings, report) {
    const selected = steps.filter(step => ClearRules.deepTypes.includes(step.type) &&
      items.get(step.type).status === "completed");
    const history = steps.find(step=>step.type==="history");
    if (history && !history.options.origins && !history.options.excludeOrigins &&
        items.get("history").status==="completed" && chrome.history?.search) {
      const endTime = report.startedAt - (history.options.historyDays || 0)*86400000;
      try {
        const rows = await chrome.history.search({text:"",startTime:0,endTime,maxResults:1});
        items.get("history").historyRemaining = rows.length>0;
      } catch { items.get("history").historyUnavailable=true; }
    }
    if (!selected.length) return;
    const types = selected.map(step => step.type);
    let tabs;
    try { tabs = await chrome.tabs.query({url:["http://*/*","https://*/*"]}); }
    catch { tabs = []; }
    const targets = probeTargets(tabs,selected[0].options);
    // Limit the work even if many tabs are open or a renderer is frozen.
    const state = report.trigger!=="manual" && settings.cleanupProbeState ?
      await loadProbes(settings.cleanupProbeState,steps) : null;
    const results = new Map();
    await inProbeBatches(targets,async ([origin,id])=>{
      const key = state ? await token(state.salt,origin) : origin;
      results.set(key,await readProbe(id,origin,types));
    });
    for (const type of types) {
      const item = items.get(type);
      item.checked = item.remaining = 0;
      for (const result of results.values()) {
        if (typeof result[type] === "boolean") item.checked++;
        if (result[type] === true) item.remaining++;
      }
      item.unchecked = targets.size - item.checked;
      if (item.remaining) item.status = "partial";
    }
    if (!state) return;
    const pending = new Map(state.pending.map(entry=>[entry.key,entry]));
    for (const {key} of state.recent) {
      const observed = results.get(key);
      const missing = types.filter(type=>typeof observed?.[type]!=="boolean");
      if (missing.length) pending.set(key,{key,id:report.id,at:report.startedAt,types:missing});
      else pending.delete(key);
    }
    state.recent = [];
    state.pending = [...pending.values()];
    for (const type of types) items.get(type).deferred = state.pending.filter(entry=>
      entry.id===report.id && entry.types.includes(type)).length;
    return state;
  }

  async function showPauseBadge(paused) {
    const action = chrome.action;
    await action.setBadgeText({ text: paused ? "||" : "" });
    if (paused) await action.setBadgeBackgroundColor({ color: "#ff9800" });
  }

  let queuedVisits;
  function queueCleanup(task) {
    // Never merge visits across a removal or a settings change.
    queuedVisits = undefined;
    const operation = clearQueue.then(task);
    clearQueue = operation.catch(() => {});
    return operation;
  }

  function requestClear(trigger, options = {}) {
    return queueCleanup(async () => {
      try {
        return await performClear(trigger, options);
      } catch (error) {
        await reconcileCleanupReports().catch(() => {});
        throw error;
      }
    });
  }

  void SuperModuleHost.ready
    .then(() => {
      if (SuperModuleHost.isEnabled("cleanup"))
        return queueCleanup(async () => {
          await reconcileCleanupReports();
          const { paused, pauseUntil } = await local.get({ paused: false, pauseUntil: null });
          if (!SuperModuleHost.isEnabled("cleanup")) return;
          if (paused && pauseUntil && Date.parse(pauseUntil) <= Date.now()) return handleResume({paused, pauseUntil});
          // The worker may have stopped between the alarm and the storage write.
          const alarm = await chrome.alarms.get?.("pause-resume");
          const when = paused ? Date.parse(pauseUntil) : NaN;
          if (Number.isFinite(when) ? alarm?.scheduledTime !== when : alarm)
            await scheduleResume(when);
          if (paused) await showPauseBadge(true);
        });
    })
    .catch(() => console.warn("Cleanup reports unavailable"));

  async function performClear(trigger, { settingsSnapshot, expectedPlan, sessionId } = {}) {
    await SuperModuleHost.ready;
    const startedAt = Date.now();
    const skip = { cleared: false, startedAt };
    if (!SuperModuleHost.isEnabled("cleanup")) return skip;
    // Closing the last window can beat the bookmark event debounce. Refresh
    // mirrors first. A manual preview for an older list will then be rejected.
    if (chrome.bookmarks?.getTree) {
      const watches = await local.get(ClearRules.watchKeys);
      if (ClearRules.watchKeys.some(name => watches[name]?.mirror === true)) await scanBookmarks();
    }
    const settings = await local.get(DEFAULT_SETTINGS);
    if (sessionId && settings.completedCleanupSession?.id === sessionId)
      return { cleared: true, startedAt: settings.completedCleanupSession.startedAt };
    if (trigger === "manual") {
      if (expectedPlan === undefined) Object.assign(settings, settingsSnapshot);
    } else {
      if (settings.enabled !== true) return { ...skip, suppressed: true };
      if (settings.paused) {
        if (!(Date.parse(settings.pauseUntil) <= startedAt)) return { ...skip, suppressed: true };
        await handleResume(settings);
      }
      if (trigger === "exit" && (await browsingWindows()).length) return skip;
    }
    const targets = Object.keys(categories).filter((type) => settings[flag(type)] === true);
    if (!targets.length && expectedPlan === undefined) return skip;
    const reports = await reconcileCleanupReports();
    const report = {
      id: makeUniqueId("cleanup"),
      trigger,
      startedAt,
      status: "running",
      items: targets.map((type) => ({ type, status: "skipped" })),
    };
    let steps;
    try {
      steps = ClearRules.cleanupSteps(settings);
      for (const { type, options } of steps) {
        if (type === "readerCache") {
          if (typeof globalThis.caches?.delete !== "function" || typeof globalThis.caches?.has !== "function")
            throw Error("CleanupApiUnavailable");
          continue;
        }
        if (type === "history" && options.historyDays !== undefined) {
          const scoped = options.origins || options.excludeOrigins;
          const required = scoped ? ["search","deleteUrl"] : ["deleteRange"];
          if (scoped && options.historyDays) required.push(options.origins ? "getVisits" : "deleteRange");
          if (required.some(name => typeof chrome.history?.[name] !== "function")) throw Error("CleanupApiUnavailable");
          continue;
        }
        const method = type === "cookies" ? "removeCookies" : "remove";
        if (typeof chrome.browsingData?.[method] !== "function") throw Error("CleanupApiUnavailable");
      }
    } catch (error) {
      report.status = "blocked";
      report.finishedAt = Date.now();
      report.items = targets.map((type) => ({ type, status: "blocked" }));
      await finishCleanupReport(report, reports, { lastClearErrorAt: new Date().toISOString() });
      throw error;
    }
    if (expectedPlan !== undefined && ClearRules.cleanupPlanToken(steps) !== expectedPlan)
      throw Error("CleanupSettingsChanged");
    if (!steps.length) return { cleared: false, startedAt };

    const items = new Map(report.items.map((item) => [item.type, item]));
    for (const step of steps) items.get(step.type).status = "pending";
    await local.set({ activeCleanupReport: report });
    // Legacy manual requests use the popup snapshot. All other plans must still
    // match the saved filters at each irreversible browser call.
    const planned = expectedPlan ?? (trigger === "manual" ? undefined : ClearRules.cleanupPlanToken(steps));
    const checks = {
      ...ClearRules.filterDefaults(), ...selection,
      [moduleKey]: true, enabled: true, paused: false,
    };
    async function checkPlan() {
      // Desativar o módulo pode iniciar a parada enquanto uma etapa anterior
      // ainda está no navegador. Confira os dois estados após o último await.
      const [current, windows] = await Promise.all([
        local.get(checks),
        trigger === "exit" ? browsingWindows() : [],
      ]);
      let changed = false;
      if (planned !== undefined) {
        try {
          changed = ClearRules.cleanupPlanToken(ClearRules.cleanupSteps(current)) !== planned;
        } catch {
          changed = true;
        }
      }
      const suppressed = trigger !== "manual" && (current.enabled !== true || Boolean(current.paused));
      const blocked = changed || windows.length || !SuperModuleHost.isEnabled("cleanup") ||
        current[moduleKey] !== true || suppressed;
      return {changed,suppressed,blocked};
    }
    const failureStatus = () => report.items.some(entry =>
      entry.status === "completed" || entry.status === "partial") ? "partial" : "failed";
    for (const step of steps) {
      const item = items.get(step.type);
      item.status = "running";
      if (step.options.excludeOrigins) item.scope = "exclude";
      else if (step.options.origins) item.scope = "include";
      await local.set({ activeCleanupReport: report });
      const {changed,suppressed,blocked} = await checkPlan();
      if (blocked) {
        for (const entry of report.items) {
          if (entry.status === "running" || entry.status === "pending") entry.status = "skipped";
        }
        if (report.items.every(entry => entry.status === "skipped")) {
          await local.set({ activeCleanupReport: null });
        } else {
          report.status = failureStatus();
          report.finishedAt = Date.now();
          await finishCleanupReport(report, reports);
        }
        if (changed && (trigger === "manual" || step === steps[0])) throw Error("CleanupSettingsChanged");
        return { ...skip, suppressed };
      }
      let deleted = false;
      try {
        await removeCleanupStep(step,startedAt,async () => {
          if ((await checkPlan()).blocked) throw Error("CleanupSettingsChanged");
        }, () => { deleted = true; });
        item.status = "completed";
        if (step.type==="readerCache") item.readerRemaining=false;
      } catch {
        item.status = deleted ? "partial" : "failed";
      }
      await local.set({ activeCleanupReport: report });
    }

    const probes = await verifyStorage(steps,items,settings,report);
    const verification = probes ? {cleanupProbeState:probes} : {};
    if (probes) await scheduleProbes(probes).catch(()=>{});
    report.finishedAt = Date.now();
    const now = new Date(report.finishedAt).toISOString();
    const completed = report.items.filter(item => item.status === "completed");
    if (completed.length !== steps.length) {
      report.status = failureStatus();
      await finishCleanupReport(report, reports, { ...verification, lastClearErrorAt: now });
      throw Error("CleanupFailed");
    }
    report.status = "completed";
    const labels = getTypeLabels();
    const clearedTypeKeys = completed.map(item => item.type);

    const { firstSuccessfulClearAt, successfulClearCount } = settings;
    const success = {
      firstSuccessfulClearAt: firstSuccessfulClearAt || now,
      lastSuccessfulClearAt: now,
      successfulClearCount: (successfulClearCount || 0) + 1,
    };
    await finishCleanupReport(report, reports, {
      ...verification,
      ...success,
      ...(sessionId ? { completedCleanupSession: { id: sessionId, startedAt } } : {}),
      lastClearTime: now,
      lastClearTypeKeys: clearedTypeKeys,
      lastClearTypes: clearedTypeKeys.map(type => labels[type]),
      lastClearReason: trigger,
      lastClearErrorAt: null,
      notifDismissed: null,
      pendingClearNotification: null,
    });
    return { cleared: true, startedAt };
  }

  const noticePrefix = "clear-done-";
  async function notifyCleanupError(id) {
    try {
      await notificationPreferenceQueue;
      const preferences = await local.get({cleanupNotifications: true});
      if (preferences.cleanupNotifications === false || !SuperModuleHost.isEnabled("cleanup")) return;
      await SuperI18n.ready;
      await chrome.notifications.create(noticePrefix + id, {
        type: "basic", iconUrl: "icons/icon128.png",
        title: "Super Extensão", message: SuperI18n.t("uiCleanupAutoFailed"),
        buttons: [{title: SuperI18n.t("desktopNotifSettings")}],
      });
    } catch {
      await local.set({lastNotificationErrorAt: new Date().toISOString()}).catch(() => {});
    }
  }

  // A fila de eventos preserva a ordem de abertura e fechamento, inclusive ao criar a janela de ajustes.
  let events = Promise.resolve();
  function listen(event, handler) {
    if (!event) return;
    SuperModuleHost.listen("cleanup", event, (...args) => {
      events = events
        .then(() => {
          if (SuperModuleHost.isEnabled("cleanup")) return handler(...args);
        })
        .catch(async () => {
          console.warn("Cleanup event failed");
          if (event === chrome.windows.onRemoved || event === chrome.runtime.onStartup)
            await local.set({ lastClearErrorAt: new Date().toISOString() }).catch(() => {});
        });
      return events;
    });
  }
  async function settingsWindows() {
    const { settingsWindowIds } = await local.get({ settingsWindowIds: [] });
    return Array.isArray(settingsWindowIds) ? settingsWindowIds.filter(Number.isInteger) : [];
  }
  async function openSettings(id, index = 0) {
    if (index !== 0 || !id.startsWith(noticePrefix)) return;
    const popup = await chrome.windows.create({
      type: "popup",
      url: chrome.runtime.getURL("options.html"),
      focused: true,
      width: 600,
      height: 760,
    });
    if (Number.isInteger(popup.id))
      await local.set({ settingsWindowIds: [...(await settingsWindows()), popup.id] });
    await chrome.notifications.clear(id);
  }
  listen(chrome.notifications?.onClicked, openSettings);
  listen(chrome.notifications?.onButtonClicked, openSettings);

  function pendingId(state) {
    if (typeof state.pendingSession?.id === "string" && state.pendingSession.id)
      return state.pendingSession.id;
    if (state.pendingClear || state.lastExitTime) return "legacy-" + (state.lastExitTime || "pending");
  }
  // A restored window can arrive before onStartup. A session armed by
  // this worker belongs to the current launch, even in that event order.
  let armedSessionId;
  async function startSession() {
    if (!SuperModuleHost.isEnabled("cleanup")) return;
    const pendingSession = { id: makeUniqueId("session"), markedAt: Date.now() };
    await local.set({ ...sessionFields, pendingSession });
    armedSessionId = pendingSession.id;
    return pendingSession;
  }
  async function clearPendingSession(trigger, session) {
    if (scanTimer !== undefined) {
      clearTimeout(scanTimer);
      scanTimer = undefined;
      await queueCleanup(scanBookmarks);
    }
    const result = await requestClear(trigger, { sessionId: session.id });
    // An intentionally skipped exit must not turn into a deferred deletion
    // when a timed pause expires. Actual failures remain eligible for retry.
    if ((result.cleared || result.suppressed) && pendingId(await local.get(sessionFields)) === session.id) {
      await local.set(sessionFields);
    }
    return result;
  }
  // A popup has its own lifetime, unlike a new tab in the closing window.
  // Only its own page closes itself. Never close a user's window by ID.
  const helperWindows = new Set();
  let exitHelper;
  async function browsingWindows() {
    return (await chrome.windows.getAll()).filter(win => !helperWindows.has(win.id));
  }
  function releaseHelper(helper) {
    if (!helper || helper !== exitHelper) return;
    exitHelper = undefined;
    helper.port?.disconnect();
  }
  chrome.runtime.onConnect?.addListener(port => {
    if (port.name !== "cleanup-exit") return;
    const helper = exitHelper;
    if (!helper || port.sender?.url !== helper.url || helper.port) return port.disconnect();
    helper.port = port;
    port.onDisconnect.addListener(() => releaseHelper(helper));
  });
  async function prepareExit(id) {
    if (exitHelper || helperWindows.has(id)) return;
    const [state, windows] = await Promise.all([local.get(DEFAULT_SETTINGS), browsingWindows()]);
    if (windows.some(win => win.id !== id) || !pendingId(state) || !state.enabled ||
        (state.paused && !(Date.parse(state.pauseUntil) <= Date.now())) ||
        !SuperModuleHost.isEnabled("cleanup") || !ClearRules.cleanupSteps(state).length) return;
    const helper = {id, url:chrome.runtime.getURL("cleanup-exit.html") + "?id=" + crypto.randomUUID()};
    exitHelper = helper;
    try {
      const popup = await chrome.windows.create({type:"popup", state:"minimized", focused:false, url:helper.url});
      if (!Number.isInteger(popup?.id)) return releaseHelper(helper);
      helperWindows.add(popup.id);
      // Do not leave a window behind if shutdown was cancelled.
      setTimeout(() => { if (!helper.running) releaseHelper(helper); }, 10000);
    } catch {
      // Chromium may already be shutting down. Keep the normal exit path.
      releaseHelper(helper);
    }
  }
  async function handleWindowRemoved(id) {
    if (helperWindows.delete(id)) return;
    const helper = exitHelper?.id === id ? exitHelper : undefined;
    if (helper) helper.running = true;
    try {
      await clearLastWindow(id);
    } finally {
      releaseHelper(helper);
    }
  }
  async function clearLastWindow(id) {
    // Minimize round trips while the browser is shutting down.
    const [state, windows] = await Promise.all([
      local.get({ ...sessionFields, completedCleanupSession: null, settingsWindowIds: [] }),
      browsingWindows(),
    ]);
    const known = Array.isArray(state.settingsWindowIds) ? state.settingsWindowIds : [];
    const settingsOnly = known.includes(id);
    if (settingsOnly) await local.set({ settingsWindowIds: known.filter((value) => value !== id) });
    if (windows.length) return;
    const current = pendingId(state);
    if (!current && (settingsOnly || state.completedCleanupSession)) return;
    const session = current ? { id: current } : await startSession();
    if (session) await clearPendingSession("exit", session);
  }
  async function handleWindowCreated(window) {
    if (helperWindows.has(window.id)) return;
    if (window.type === "popup" && (await settingsWindows()).includes(window.id)) return;
    const state = await local.get({ ...sessionFields, completedCleanupSession: null });
    const id = pendingId(state);
    // Keep an outstanding exit intact until startup can recover it.
    if (!id || id === state.completedCleanupSession?.id) await startSession();
  }
  async function handleStartup() {
    const state = await local.get({ ...sessionFields, pendingClearNotification: null });
    const id = pendingId(state);
    if (state.pendingClearNotification)
      await local.set({pendingClearNotification: null});
    if (id && id === armedSessionId) return;
    try {
      if (id) await clearPendingSession("startup", { id });
    } finally {
      await startSession();
    }
  }
  // One local folder per destination. Keep the previous domain set so a manual
  // removal from the list is not undone by an unrelated bookmark event.
  const watchKeys = ClearRules.watchKeys.map(name => name.slice("cleanupWatch:".length));
  async function updateBookmarkLists() {
    if (!SuperModuleHost.isEnabled("cleanup")) return;
    const names = ClearRules.watchKeys;
    const watches = await local.get(names);
    if (!names.some(name => watches[name])) return;
    const folders = new Map(ClearRules.bookmarkFolders(await chrome.bookmarks.getTree(), true)
      .map(folder => [folder.id, folder]));
    const lists = await local.get(watchKeys);
    const patch = {};
    for (const key of watchKeys) {
      const name = "cleanupWatch:" + key;
      let watch = watches[name];
      if (!watch || !Array.isArray(watch.seen)) continue;
      if (watch.id === null && Array.isArray(watch.route)) {
        // A synced folder can arrive later. Existing links become the baseline.
        const resolved = ClearRules.resolveWatch([...folders.values()],watch);
        if (resolved.missing) continue;
        patch[name] = watch = resolved;
        if (!watch.mirror) continue;
      }
      const folder = folders.get(watch.id);
      if (!folder) {
        if (!watch.missing) patch[name] = {...watch, missing: true};
        continue;
      }
      const {domains} = ClearRules.bookmarkDomains(folder.node, watch.recursive);
      const seen = new Set(watch.seen);
      const fresh = domains.filter(domain => !seen.has(domain));
      if (watch.mirror === true) {
        // A missing folder never means an empty list. Only an existing
        // folder is authoritative, including when its last link was removed.
        const before = ClearRules.normalizeList(lists[key] ?? []);
        if (JSON.stringify(before) !== JSON.stringify(domains)) patch[key] = domains;
      } else if (fresh.length) {
        const before = ClearRules.normalizeList(lists[key] === undefined ? [] : lists[key]);
        const after = ClearRules.normalizeList([...before, ...fresh]);
        if (after.length !== before.length) patch[key] = after;
      }
      if (watch.missing || watch.label !== folder.label || fresh.length || seen.size !== domains.length ||
          JSON.stringify(watch.route) !== JSON.stringify(folder.route))
        patch[name] = {...watch, label: folder.label, route:folder.route, missing: false, seen: domains};
    }
    if (Object.keys(patch).length && SuperModuleHost.isEnabled("cleanup")) await local.set(patch);
  }
  function scanBookmarks() {
    return globalThis.navigator?.locks?.request
      ? navigator.locks.request("super-extension:popup-settings", updateBookmarkLists)
      : updateBookmarkLists();
  }
  let scanTimer;
  function scheduleScan() {
    if (scanTimer !== undefined) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = undefined;
      void queueCleanup(scanBookmarks).catch(() => console.warn("Bookmark import failed"));
    }, 400);
  }
  for (const event of ["onCreated", "onChanged", "onMoved", "onRemoved", "onImportEnded"]) {
    if (chrome.bookmarks?.getTree && chrome.bookmarks[event]) SuperModuleHost.listen("cleanup", chrome.bookmarks[event], scheduleScan);
  }
  // A settings sync can install a binding or change a list without emitting
  // a bookmark event. Reconcile after the settings write releases its lock.
  if (chrome.bookmarks?.getTree && chrome.storage.onChanged) {
    SuperModuleHost.listen("cleanup", chrome.storage.onChanged, (changes,area) => {
      if (area === "local" && watchKeys.some(key => changes[key] || changes["cleanupWatch:" + key])) scheduleScan();
    });
  }
  if (chrome.bookmarks?.getTree) void SuperModuleHost.ready.then(() => {
    if (SuperModuleHost.isEnabled("cleanup")) return queueCleanup(scanBookmarks);
  }).catch(() => console.warn("Bookmark import unavailable"));

  if (chrome.tabs?.onUpdated) {
    const refresh = () => queueCleanup(()=>observe());
    void SuperModuleHost.ready.then(()=>{
      if (SuperModuleHost.isEnabled("cleanup")) return refresh();
    }).catch(()=>console.warn("Cleanup verification unavailable"));
    if (chrome.storage.onChanged) SuperModuleHost.listen("cleanup",chrome.storage.onChanged,(changes,area)=>{
      if (area==="local" && probeKeys.some(key=>changes[key])) return refresh();
    });
    SuperModuleHost.listen("cleanup",chrome.tabs.onUpdated,(id,change,tab)=>{
      if ((!change.url && change.status!=="complete") || !tab || tab.incognito || tab.discarded) return;
      const url = change.url || tab.url;
      if (!/^https?:\/\//.test(url)) return;
      const origin = new URL(url).origin;
      if (queuedVisits && queuedVisits.size < probeBatchSize) {
        queuedVisits.set(origin,{id,url:origin});
        return;
      }
      const batch = new Map([[origin,{id,url:origin}]]);
      const task = queueCleanup(()=>{
        if (queuedVisits===batch) queuedVisits=undefined;
        if (observeVisits && SuperModuleHost.isEnabled("cleanup")) return observe([...batch.values()]);
      });
      queuedVisits = batch;
      return task;
    });
  }
  if (chrome.runtime.onConnect) listen(chrome.tabs?.onRemoved, (_tabId, info) => {
    if (info.isWindowClosing) return prepareExit(info.windowId);
  });
  listen(chrome.windows.onCreated, handleWindowCreated);
  listen(chrome.windows.onRemoved, handleWindowRemoved);
  // Chromium sends one startup per browser process. A second delivery must
  // never consume the fresh session just armed by the first delivery.
  let startupHandled = false;
  listen(chrome.runtime.onStartup, () => {
    if (startupHandled) return;
    startupHandled = true;
    return handleStartup();
  });
  listen(chrome.runtime.onInstalled, async () => {
    const stored = await local.get(Object.keys(DEFAULT_SETTINGS));
    const missing = Object.entries(DEFAULT_SETTINGS).filter(([key]) => !Object.hasOwn(stored, key));
    await local.set({
      ...Object.fromEntries(missing),
      ...(stored.historyDays === 30 ? {historyDays:28} : {}),
      clearPasswords: false,
      installDate: stored.installDate || new Date().toISOString(),
    });
    if (!pendingId(stored)) await startSession();
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!["pause", "resume", "clearNow", "setCleanupNotifications"].includes(msg?.action)) return;
    // Content scripts also carry our runtime ID. Only the options/popup document
    // may request cleanup or change its automation settings.
    if (!sender?.id || sender.id !== chrome.runtime.id || typeof sender.url !== "string" ||
        ![chrome.runtime.getURL("popup.html"), chrome.runtime.getURL("options.html")].includes(sender.url.split(/[?#]/, 1)[0])) return;
    void SuperModuleHost.ready
      .then(() => {
        if (!SuperModuleHost.isEnabled("cleanup")) {
          sendResponse({ ok: false, error: "ModuleDisabled" });
          return;
        }
        handleCleanupMessage(msg, sender, sendResponse);
      })
      .catch(() => sendResponse({ ok: false, error: "ModuleUnavailable" }));
    return true;
  });
  function handleCleanupMessage(msg, sender, sendResponse) {
    if (msg.action === "setCleanupNotifications") {
      const value = msg.value;
      if (typeof value !== "boolean") {
        sendResponse({ ok: false, error: "Invalid notification preference" });
        return false;
      }
      const write = notificationPreferenceQueue.then(() => local.set({ cleanupNotifications: value }));
      notificationPreferenceQueue = write.catch(() => {});
      write.then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false, error: "Notification preference unavailable" })
      );
      return true;
    }
    if (msg.action === "pause" || msg.action === "resume") {
      const operation = msg.action === "resume" ? () => handleResume() : () => handlePause(msg.duration);
      queueCleanup(operation).then(
        () => sendResponse({ ok: true }),
        reason => sendResponse({ ok: false, error: String(reason) })
      );
      return true;
    }
    if (msg.action === "clearNow") {
      void runConfirmedCleanup(msg).then(sendResponse, reason =>
        sendResponse({ ok: false, error: reason?.message || String(reason) })
      );
      return true;
    }
  }

  async function runConfirmedCleanup({ settings, expectedPlan }) {
    let confirmed;
    try {
      confirmed = normalizeManualSettings(settings);
    } catch (reason) {
      return { ok: false, error: String(reason) };
    }
    if (!confirmed) return { ok: false, error: "Missing confirmed settings" };
    if (expectedPlan === undefined && [...ClearRules.deepTypes,"readerCache"].some(type=>confirmed[flag(type)]))
      return {ok:false,error:"CleanupSettingsChanged"};
    if (expectedPlan !== undefined && ClearRules.cleanupPlanToken(ClearRules.cleanupSteps(confirmed)) !== expectedPlan)
      return { ok: false, error: "CleanupSettingsChanged" };
    const { cleared } = await requestClear("manual", { expectedPlan, settingsSnapshot: confirmed });
    return { ok: true, cleared };
  }

  async function scheduleResume(when) {
    if (!Number.isFinite(when)) return chrome.alarms.clear("pause-resume");
    // A fired one-shot alarm must retry if resuming fails, without a tight loop.
    await chrome.alarms.create("pause-resume", { when: when > Date.now() ? when : Date.now() + 60000 });
  }

  async function setPause(minutes, previous) {
    const paused = minutes !== null;
    if (paused && (!Number.isFinite(minutes) || minutes < 0)) throw Error("InvalidPause");
    const until = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    previous ??= await local.get({ paused: false, pauseUntil: null });
    try {
      await scheduleResume(Date.parse(until));
      await local.set({ paused, pauseUntil: until });
    } catch (error) {
      // Still on the cleanup queue: repair before a later edit can replace the alarm.
      await scheduleResume(previous.paused ? Date.parse(previous.pauseUntil) : NaN);
      throw error;
    }
    await showPauseBadge(paused);
  }
  const handleResume = previous => setPause(null, previous);
  const handlePause = (minutes) => setPause(minutes ?? 0);

  SuperModuleHost.listen("cleanup", chrome.alarms.onAlarm, async (alarm) => {
    if (alarm.name === CLEANUP_REPORT_ALARM) await queueCleanup(reconcileCleanupReports);
    if (alarm.name === probeAlarm) await queueCleanup(()=>observe([]));
    if (alarm.name === "pause-resume") {
      await queueCleanup(async () => {
        const saved = await local.get({ paused: false, pauseUntil: null }).catch(async error => {
          await scheduleResume(Date.now() + 60000);
          throw error;
        });
        if (!saved.paused || !saved.pauseUntil) return;
        const when = Date.parse(saved.pauseUntil);
        if (when <= Date.now()) await handleResume(saved);
        else if (Number.isFinite(when)) await scheduleResume(when);
      });
    }
  });
  SuperModuleHost.onStop("cleanup", async () => {
    if (scanTimer !== undefined) clearTimeout(scanTimer);
    scanTimer = undefined;
    await events;
    await Promise.all([clearQueue, notificationPreferenceQueue]);
  });
  return Object.freeze({
    requestClear,
    clearPendingSession,
    handleStartup,
    handleWindowCreated,
    handleWindowRemoved,
    queueCleanup,
    reconcileCleanupReports,
    get clearQueue() {
      return clearQueue;
    },
  });
})();
