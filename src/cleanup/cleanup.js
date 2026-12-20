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

  function removeCleanupStep({ type, options }) {
    const data = chrome.browsingData;
    return type === "cookies" ? data.removeCookies(options) : data.remove(options, { [type]: true });
  }

  async function showPauseBadge(paused) {
    const action = chrome.action;
    await action.setBadgeText({ text: paused ? "||" : "" });
    if (paused) await action.setBadgeBackgroundColor({ color: "#ff9800" });
  }

  function queueCleanup(task) {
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
          if (!paused || !SuperModuleHost.isEnabled("cleanup")) return;
          if (pauseUntil && Date.parse(pauseUntil) <= Date.now()) return handleResume();
          if (Number.isFinite(Date.parse(pauseUntil)) && !(await chrome.alarms.get?.("pause-resume")))
            await chrome.alarms.create("pause-resume", { when: Date.parse(pauseUntil) });
          await showPauseBadge(true);
        });
    })
    .catch((error) => console.warn("Cleanup reports unavailable", error));

  async function performClear(trigger, { settingsSnapshot, expectedPlan, sessionId } = {}) {
    await SuperModuleHost.ready;
    const startedAt = Date.now();
    const skip = { cleared: false, startedAt };
    if (!SuperModuleHost.isEnabled("cleanup")) return skip;
    const settings = await local.get(DEFAULT_SETTINGS);
    if (sessionId && settings.completedCleanupSession?.id === sessionId)
      return { cleared: true, startedAt: settings.completedCleanupSession.startedAt };
    if (trigger === "manual") {
      if (expectedPlan === undefined) Object.assign(settings, settingsSnapshot);
    } else {
      if (settings.enabled !== true) return { ...skip, suppressed: true };
      if (settings.paused) {
        if (!(Date.parse(settings.pauseUntil) <= startedAt)) return { ...skip, suppressed: true };
        await handleResume();
      }
      if (trigger === "exit" && (await chrome.windows.getAll()).length) return skip;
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
      for (const { type } of steps) {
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
    for (const step of steps) {
      const item = items.get(step.type);
      item.status = "running";
      if (step.options.excludeOrigins) item.scope = "exclude";
      else if (step.options.origins) item.scope = "include";
      await local.set({ activeCleanupReport: report });
      // Desativar o módulo pode iniciar a parada enquanto uma etapa anterior
      // ainda está no navegador. Confira os dois estados após o último await.
      const [current, windows] = await Promise.all([
        local.get(checks),
        trigger === "exit" ? chrome.windows.getAll() : [],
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
      if (
        changed || windows.length ||
        !SuperModuleHost.isEnabled("cleanup") ||
        current[moduleKey] !== true ||
        suppressed
      ) {
        for (const entry of report.items) {
          if (entry.status === "running" || entry.status === "pending") entry.status = "skipped";
        }
        if (report.items.every(entry => entry.status === "skipped")) {
          await local.set({ activeCleanupReport: null });
        } else {
          report.status = report.items.some(entry => entry.status === "completed") ? "partial" : "failed";
          report.finishedAt = Date.now();
          await finishCleanupReport(report, reports);
        }
        if (changed && (trigger === "manual" || step === steps[0])) throw Error("CleanupSettingsChanged");
        return { ...skip, suppressed };
      }
      try {
        await removeCleanupStep(step);
        item.status = "completed";
      } catch {
        item.status = "failed";
      }
      await local.set({ activeCleanupReport: report });
    }

    report.finishedAt = Date.now();
    const now = new Date(report.finishedAt).toISOString();
    const completed = report.items.filter(item => item.status === "completed");
    if (completed.length !== steps.length) {
      report.status = completed.length ? "partial" : "failed";
      await finishCleanupReport(report, reports, { lastClearErrorAt: now });
      throw Error("CleanupFailed");
    }
    report.status = "completed";
    const labels = getTypeLabels();
    const clearedTypeKeys = completed.map(item => item.type);

    const notificationReceipt = {
      id: makeUniqueId("receipt"),
      trigger,
      time: now,
      clearedTypeKeys,
    };

    const { firstSuccessfulClearAt, successfulClearCount } = settings;
    const success = {
      firstSuccessfulClearAt: firstSuccessfulClearAt || now,
      lastSuccessfulClearAt: now,
      successfulClearCount: (successfulClearCount || 0) + 1,
    };
    await finishCleanupReport(report, reports, {
      ...success,
      ...(sessionId ? { completedCleanupSession: { id: sessionId, startedAt } } : {}),
      lastClearTime: now,
      lastClearTypeKeys: clearedTypeKeys,
      lastClearTypes: clearedTypeKeys.map(type => labels[type]),
      lastClearReason: trigger,
      lastClearErrorAt: null,
      notifDismissed: null,
      pendingClearNotification: notificationReceipt,
    });

    // A confirmação de gravação do relatório precede a entrega da notificação.
    // O sistema pode demorar a criar o aviso. A limpeza já foi confirmada.
    void deliverPendingClearNotification(notificationReceipt);
    return { cleared: true, startedAt, notificationReceipt };
  }

  const noticePrefix = "clear-done-";
  async function deliverPendingClearNotification(receipt, { deferred = false } = {}) {
    if (typeof receipt?.id !== "string") return false;
    try {
      await notificationPreferenceQueue;
      const preferences = await local.get({ cleanupNotifications: true });
      if (preferences.cleanupNotifications !== false && SuperModuleHost.isEnabled("cleanup")) {
        await SuperI18n.ready;
        const t = SuperI18n.t;
        const date = new Date(receipt.time ?? receipt.finishedAt ?? Date.now());
        const time = date.toLocaleString(SuperI18n.locale, { dateStyle: "short", timeStyle: "short" });
        const labels = getTypeLabels();
        const keys = receipt.clearedTypeKeys ?? receipt.typeKeys;
        const names = Array.isArray(keys)
          ? keys.map((key) => labels[key]).filter(Boolean)
          : receipt.clearedTypes;
        const exit = receipt.trigger === "exit";
        const template = exit
          ? deferred
            ? "Deferred"
            : "Exit"
          : receipt.trigger === "startup"
          ? "Recovery"
          : "";
        const options = {
          type: "basic",
          iconUrl: "icons/icon128.png",
          priority: exit ? 2 : 1,
          title: t(exit ? "desktopNotif" + template + "Title" : "desktopNotifTitle"),
          message: t("desktopNotif" + template + "Body", [time]),
          buttons: [{ title: t("desktopNotifSettings") }],
        };
        if (Array.isArray(names) && names.length)
          options.contextMessage = t("desktopNotifContext", [names.join(", ")]);
        await chrome.notifications.create(noticePrefix + receipt.id, options);
      }
      await queueCleanup(async () => {
        const { pendingClearNotification } = await local.get({ pendingClearNotification: null });
        if (pendingClearNotification?.id === receipt.id)
          await local.set({ pendingClearNotification: null, lastNotificationErrorAt: null });
      });
      return true;
    } catch {
      await local.set({ lastNotificationErrorAt: new Date().toISOString() }).catch(() => {});
      return false;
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
  async function startSession() {
    if (!SuperModuleHost.isEnabled("cleanup")) return;
    const pendingSession = { id: makeUniqueId("session"), markedAt: Date.now() };
    await local.set({ ...sessionFields, pendingSession });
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
  async function handleWindowRemoved(id) {
    const known = await settingsWindows();
    const settingsOnly = known.includes(id);
    if (settingsOnly) await local.set({ settingsWindowIds: known.filter((value) => value !== id) });
    const state = await local.get({ ...sessionFields, completedCleanupSession: null });
    if ((await chrome.windows.getAll()).length) return;
    const current = pendingId(state);
    if (!current && (settingsOnly || state.completedCleanupSession)) return;
    const session = current ? { id: current } : await startSession();
    if (session) await clearPendingSession("exit", session);
  }
  async function handleWindowCreated(window) {
    if (window.type === "popup" && (await settingsWindows()).includes(window.id)) return;
    await startSession();
  }
  async function handleStartup() {
    const state = await local.get({ ...sessionFields, pendingClearNotification: null });
    const id = pendingId(state);
    if (state.pendingClearNotification)
      await deliverPendingClearNotification(state.pendingClearNotification, { deferred: true });
    try {
      if (id) await clearPendingSession("startup", { id });
    } finally {
      await startSession();
    }
  }
  // One local folder per destination. Keep the previous domain set so a manual
  // removal from the list is not undone by an unrelated bookmark event.
  const watchKeys = Object.values(ClearRules.SITE_FILTERS)
    .flatMap(({includeKey, excludeKey}) => [includeKey, excludeKey]);
  async function updateBookmarkLists() {
    if (!SuperModuleHost.isEnabled("cleanup")) return;
    const names = watchKeys.map(key => "cleanupWatch:" + key);
    const watches = await local.get(names);
    if (!names.some(name => watches[name])) return;
    const folders = new Map(ClearRules.bookmarkFolders(await chrome.bookmarks.getTree(), true)
      .map(folder => [folder.id, folder]));
    const lists = await local.get(watchKeys);
    const patch = {};
    for (const key of watchKeys) {
      const name = "cleanupWatch:" + key;
      const watch = watches[name];
      if (!watch || !Array.isArray(watch.seen)) continue;
      const folder = folders.get(watch.id);
      if (!folder) {
        if (!watch.missing) patch[name] = {...watch, missing: true};
        continue;
      }
      const {domains} = ClearRules.bookmarkDomains(folder.node, watch.recursive);
      const seen = new Set(watch.seen);
      const fresh = domains.filter(domain => !seen.has(domain));
      if (fresh.length) {
        const before = ClearRules.normalizeList(lists[key] === undefined ? [] : lists[key]);
        const after = ClearRules.normalizeList([...before, ...fresh]);
        if (after.length !== before.length) patch[key] = after;
      }
      if (watch.missing || watch.label !== folder.label || fresh.length || seen.size !== domains.length)
        patch[name] = {...watch, label: folder.label, missing: false, seen: domains};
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
  if (chrome.bookmarks?.getTree) void SuperModuleHost.ready.then(() => {
    if (SuperModuleHost.isEnabled("cleanup")) return queueCleanup(scanBookmarks);
  }).catch(() => console.warn("Bookmark import unavailable"));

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
      const operation = msg.action === "resume" ? handleResume : () => handlePause(msg.duration);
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
    if (expectedPlan !== undefined && ClearRules.cleanupPlanToken(ClearRules.cleanupSteps(confirmed)) !== expectedPlan)
      return { ok: false, error: "CleanupSettingsChanged" };
    const { cleared } = await requestClear("manual", { expectedPlan, settingsSnapshot: confirmed });
    return { ok: true, cleared };
  }

  async function setPause(minutes) {
    const paused = minutes !== null;
    if (paused && (!Number.isFinite(minutes) || minutes < 0)) throw Error("InvalidPause");
    const until = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    if (until) await chrome.alarms.create("pause-resume", { when: Date.parse(until) });
    else await chrome.alarms.clear("pause-resume");
    await local.set({ paused, pauseUntil: until });
    await showPauseBadge(paused);
  }
  const handleResume = () => setPause(null);
  const handlePause = (minutes) => setPause(minutes ?? 0);

  SuperModuleHost.listen("cleanup", chrome.alarms.onAlarm, async (alarm) => {
    if (alarm.name === CLEANUP_REPORT_ALARM) await queueCleanup(reconcileCleanupReports);
    if (alarm.name === "pause-resume") {
      await queueCleanup(async () => {
        const { paused, pauseUntil } = await local.get({ paused: false, pauseUntil: null });
        if (paused && pauseUntil && Date.parse(pauseUntil) <= Date.now()) await handleResume();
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
    deliverPendingClearNotification,
    queueCleanup,
    reconcileCleanupReports,
    get clearQueue() {
      return clearQueue;
    },
  });
})();
