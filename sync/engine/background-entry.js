import {service} from "./controller.cjs";
import {logger as Logger} from "./logger.cjs";
import {i18n} from "../source/catalog.cjs";
import {createTabResource} from "./tabs.cjs";
import { uiMessages, requestStageMessages } from "../source/messages";
import { synchronize, profileScope, supportsOwnEngine } from "./runner.cjs";
import { createGitClient } from "./git";
import { fingerprint } from "./crypto.cjs";
import { isSupportedProvider } from "../providers.cjs";
import { authorizeDrive, isDriveAuthError } from "./authorize.cjs";
import { diagnostic, providerCode, reasonText } from "./drive-diagnostics.cjs";
import { protectSettingsState } from "./settings-state.cjs";
import { equal } from "./settings-merge.cjs";
import { matches as bookmarkMetadataChanged } from "./map-settings.cjs";
import { destination, existingPatch, list as listReceived, received } from "./settings-profiles.cjs";

const {controller,accounts:Account,profiles}=service();
const reconnecting = new Set();
const conflictReasons = {
  server:["última seleção de servidor","last server selection"],
  routing:["regras de roteamento","routing rules"],
  tasks:["tarefas","tasks"],
  notes:["notas","notes"],
  links:["atalhos","links"],
  messages:["mensagens","messages"],
  removal:["remoção e edição simultâneas","concurrent removal and edit"],
  name:["nome do repositório","repository name"],
  favorite:["repositório favorito","favorite repository"],
  restricted:["acesso ao repositório","repository access"],
};
const conflictCategories = {
  appearance:["Aparência","Appearance"], modules:["Módulos","Modules"],
  cleanup:["Limpeza","Cleanup"], autoplay:["Reprodução automática","Autoplay"],
  tabs:["Abas","Tabs"], newtab:["Nova guia","New tab"],
  map:["Mapa de favoritos","Bookmark map"], spotify:["Spotify","Spotify"],
  reader:["Leitor","Reader"], reading:["Progresso de leitura","Reading progress"],
  vpn:["VPN","VPN"], images:["Imagens","Images"], credentials:["Credenciais","Credentials"],
};
const configuration = async () => {
  const result=await chrome.storage.local.get({"superSync:accountsLocked":null,"superSync:oauthClients":{}});
  return {accountsLocked:result["superSync:accountsLocked"],oauthClients:result["superSync:oauthClients"]};
};
const active = new Map();
let queue = Promise.resolve();
let notificationQueue = Promise.resolve();
const failurePrefix = "super-sync-failed-";
const failures = new Set();
let unlockingProfiles = false;
const originalUnlock = controller.unlock.bind(controller);
const originalCancel = controller.cancelSync.bind(controller);
const key = (id) => `superSync:engine[${id}]`;
const storage = {
  async load(id) {
    try {
      return await protectSettingsState(id,(await chrome.storage.local.get(key(id)))[key(id)],true);
    } catch { throw Object.assign(Error("SyncStorageFailed"),{code:"SyncStorageFailed"}); }
  },
  async save(id, state) {
    try {
      await chrome.storage.local.set({ [key(id)]: await protectSettingsState(id,state) });
    } catch {
      throw Object.assign(new Error("SyncStorageFailed"), {
        code: "SyncStorageFailed",
      });
    }
  },
};
const usesOwnEngine = supportsOwnEngine;
async function unlocked() {
  const data = await configuration();
  return (
    !unlockingProfiles &&
    controller.enabled &&
    !data.accountsLocked &&
    (await controller.getUnlocked())
  );
}
function reportSyncOutcome(id, provider, outcome) {
  if (!outcome || !chrome.notifications) return;
  const notificationId = failurePrefix + id;
  notificationQueue = notificationQueue.then(async () => {
    if (!(await unlocked())) return;
    const session = chrome.storage.session;
    const alreadyReported = failures.has(id) || (await session?.get(notificationId))?.[notificationId];
    if (outcome === "success") {
      if (!alreadyReported) return;
      await chrome.notifications.clear(notificationId);
      await session?.remove(notificationId);
      failures.delete(id);
      return;
    }
    if (alreadyReported) return;
    const locale = await globalThis.SuperPreferences.locale.get();
    const text = key => uiMessages[key]?.[locale] || uiMessages[key].en;
    const service = provider === "git" ? "Git" : "Google Drive";
    await chrome.notifications.create(notificationId, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title: `${text("SyncFailureNoticeTitle")} · ${service}`,
      message: text("SyncFailureNoticeBody"),
    });
    failures.add(id);
    await session?.set({[notificationId]: true});
  }).catch(() => Logger.log("Super Sync: failure notification unavailable"));
  return notificationQueue;
}
function openSyncFromNotice(id) {
  if (!id.startsWith(failurePrefix)) return;
  return Promise.allSettled([
    chrome.notifications.clear(id),
    chrome.tabs.create({url: chrome.runtime.getURL("sync/html/options.html#/")}),
  ]);
}
if (globalThis.SuperModuleHost) SuperModuleHost.event("sync", "notifications.onClicked", openSyncFromNotice);
else chrome.notifications?.onClicked?.addListener(openSyncFromNotice);
async function supported(account) {
  if (isSupportedProvider(account.getData().type)) return true;
  // Preserve configuration and credentials, but stop all automatic execution.
  if (!(await unlocked())) return false;
  const changes = {
    enabled: false, syncIntervalEnabled: false, syncOnStartupEnabled: false,
    scheduled: false, checkScheduled: false, syncing: false,
    clickCountEnabled: false, pendingChanges: null, error: null, errorCode: null,
  };
  if (Object.entries(changes).some(([key, value]) => account.getData()[key] !== value))
    await account.setData(changes);
  return false;
}
// Neither retained provider counts bookmark visits. Disable the inherited
// history hook as well, including profiles created before this restriction.
controller.onVisitUrl = async () => {};
for (const method of ["scheduleSync", "scheduleCheck"]) {
  const schedule = controller[method].bind(controller);
  controller[method] = async (id, ...args) => {
    if (!(await unlocked()) || !(await supported(await Account.get(id)))) return;
    return schedule(id, ...args);
  };
}
controller.scheduleAll = async () => {
  if (!(await unlocked())) return;
  for (const account of await Account.getAllAccounts()) {
    const data = account.getData();
    if (await supported(account) && (data.enabled || data.syncOnStartupEnabled || data.syncIntervalEnabled))
      await account.setData({ scheduled: true });
  }
  await controller.updateStatus();
};
async function options(account, signal) {
  const profile = { ...account.getData() };
  const {oauthClients:oauth}=await configuration();
  const legacy=await account.legacy();
  const tabs=profile.localRoot==="tabs";
  if (!tabs && profile.localRoot !== "settings") {
    const profiles = await Account.getAllAccounts();
    // Overlapping scopes need a shared ownership model. Fail closed rather than
    // run different engines against the same subtree.
    let root;
    if (profile.localRoot) {
      try { [root] = await chrome.bookmarks.getSubTree(String(profile.localRoot)); }
      catch { /* Chromium rejects the lookup when the folder was deleted. */ }
    }
    if (!root || root.url != null)
      throw Object.assign(Error("SyncLocalFolderMissing"), {code:"SyncLocalFolderMissing"});
    const descendants = new Set();
    const walk = (node) => {
      descendants.add(String(node.id));
      (node.children || []).forEach(walk);
    };
    if (root) walk(root);
    for (const other of profiles) {
      if (
        other.id === account.id ||
        !isSupportedProvider(other.getData().type) ||
        !other.getData().localRoot ||
        ["tabs","settings"].includes(other.getData().localRoot)
      )
        continue;
      const otherRoot = String(other.getData().localRoot);
      if (descendants.has(otherRoot))
        throw Object.assign(new Error("SyncOverlappingProfiles"), {
          code: "SyncOverlappingProfiles",
        });
      let ancestor = root;
      while (ancestor?.parentId) {
        if (ancestor.parentId === otherRoot)
          throw Object.assign(new Error("SyncOverlappingProfiles"), {
            code: "SyncOverlappingProfiles",
          });
        [ancestor] = await chrome.bookmarks.get(ancestor.parentId);
      }
    }
  }
  const profileConfiguration = (data, clients) => fingerprint([
    ...profileScope(data, clients),
    data.type,
    data.password, data.passphrase, data.includeSettings, data.settingsCategories, data.settingsConsent,
    data.ignorePinnedTabs,
    data.failsafe,
    ...(data.type === "git" ? [data.username, data.filePassphrase] : [clients.googleClientSecret]),
  ]);
  let expected = await profileConfiguration(profile, oauth);
  let updatedScope;
  async function validate() {
    const lock = await configuration();
    if (lock.accountsLocked)
      throw Object.assign(new Error("SyncProfilesLocked"), {
        code: "SyncProfilesLocked",
      });
    const current = await account.latest();
    const actual = await profileConfiguration(current, lock.oauthClients);
    if (expected !== actual)
      throw Object.assign(new Error("SyncProfileChanged"), {
        code: "SyncProfileChanged",
      });
  }
  async function acceptSettingsChange(before,target) {
    if (equal(before.credentials?.profiles,target.credentials?.profiles)) return;
    const incoming = target.credentials?.profiles?.[destination(profile)];
    const accepted = incoming && !profile.receivedPending ? {...profile,...existingPatch(profile,incoming)} : profile;
    expected = await profileConfiguration(accepted,oauth);
    await validate();
    updatedScope = await fingerprint(profileScope(accepted,oauth));
  }
  return {
    validate, acceptSettingsChange, updatedScope:()=>updatedScope, api:chrome,
    id: account.id,
    profile,
    oauth,
    client: profile.type === "git" ? createGitClient(profile, signal) : undefined,
    bookmarks: tabs ? createTabResource(chrome,profile,await storage.load(account.id),legacy.cache) : chrome.bookmarks,
    storage,
    settingsStorage: tabs ? undefined : chrome.storage.local,
    signal,
    legacy,
  };
}
async function execute(id, strategy, abort, dryRun = false) {
  if (!(await unlocked()) || abort.signal.aborted) return;
  const account = await Account.get(id);
  const keepAlive = setInterval(
    () => chrome.tabs.getCurrent().catch(() => {}),
    20000
  );
  const provider = account.getData().type;
  account.syncing = true;
  let outcome;
  try {
    await account.setData({
      syncing: 0.05,
      scheduled: false,
      error: null,
      errorCode: null,
      lastAttempt: Date.now(),
    });
    controller.updateStatus();
    const input = await options(account, abort.signal);
    input.profile.strategy = strategy || input.profile.strategy || "default";
    input.progress = async (value) => {
      await input.validate();
      await account.setData({ syncing: value });
      await controller.updateStatus();
    };
    input.dryRun = dryRun;
    const result = await synchronize(input);
    if (result.reload) requestReload();
    await input.validate();
    if (dryRun) {
      const pending = result.local || result.server ? result : null;
      await account.setData({
        pendingChanges: pending,
        lastCheck: Date.now(),
        checkScheduled: false,
      });
    } else {
      await account.setData({
        lastSync: Date.now(),
        errorCount: 0,
        isTransientError: false,
        pendingChanges: null,
        checkScheduled: false,
        syncEngine: provider === "git" ? "super-git-v1" : "super-drive-v1",
      });
      await controller.clearPendingNotification(id);
      outcome = "success";
      Logger.log(`Super Sync ${id}: completed`);
    }
  } catch (error) {
    const code =
      typeof error.code === "string" && (Object.hasOwn(uiMessages,error.code) ||
        ["SyncCancelled","SyncProfilesLocked"].includes(error.code)) ? error.code :
        provider === "git" ? "SyncGitRequestFailed" : "SyncGoogleRequestFailed";
    const locale = await globalThis.SuperPreferences.locale.get();
    const stage = Object.hasOwn(requestStageMessages,error.requestStage) && requestStageMessages[error.requestStage];
    const stageLabel = stage?.[locale] || stage?.en;
    const authReason = provider === "google-drive" && providerCode(error.authReason);
    const authText = provider === "google-drive" && reasonText(error.authReason,locale);
    const category = code === "SyncSettingsConflict" && Object.hasOwn(conflictCategories,error.category)
      ? conflictCategories[error.category][locale === "pt-BR" ? 0 : 1] : "";
    const detail = error.category === "reading" ? error.readingReason : error.detail;
    const reason = category && Object.hasOwn(conflictReasons,detail)
      ? conflictReasons[detail][locale === "pt-BR" ? 0 : 1] : "";
    const text = (category ? category + (reason ? " (" + reason + ")" : "") + " — " : "") +
      (authText || uiMessages[code]?.[locale] || uiMessages[code]?.en || code)
      + (stageLabel ? ` (${stageLabel})` : "");
    if (code === "SyncCancelled") await pauseJournal(id);
    const lockedNow =
      unlockingProfiles ||
      (await configuration())
        .accountsLocked;
    if (!lockedNow)
      await account.setData({
        errorCode: code === "SyncCancelled" ? null : code,
        error:
          code === "SyncCancelled"
            ? null
            : text +
              (Number.isInteger(error.status) ? ` (HTTP ${error.status})` : ""),
        errorCount: (account.getData().errorCount || 0) + 1,
        isTransientError: [
          "SyncGoogleRequestFailed",
          "SyncGoogleNetworkFailed",
          "SyncGitRequestFailed",
          "SyncGitRateLimited",
          "SyncGitRevisionChanged",
          "SyncGoogleRateLimited",
          "SyncRequestTimedOut",
          "SyncRemoteLocked",
          "SyncRemoteFileChanged",
          "SyncLocalWriteFailed",
          "SyncStorageFailed",
        ].includes(code),
      });
    if (!dryRun && !lockedNow && code !== "SyncCancelled" && !abort.signal.aborted) outcome = "failure";
    Logger.log(
      `Super Sync ${id}: ${code}${
        Number.isInteger(error.status) ? ` HTTP ${error.status}` : ""
      }${stage ? ` stage=${error.requestStage}` : ""}${authReason ? ` reason=${authReason}` : ""}${
        ["TypeError", "NetworkError", "SecurityError", "AbortError"].includes(error.reason) ? ` reason=${error.reason}` : ""
      }`
    );
  } finally {
    clearInterval(keepAlive);
    account.syncing = false;
    // Retry only the idempotent status update, never the remote operation.
    const finish = async () => {
      if (!unlockingProfiles && !(await configuration()).accountsLocked)
        await account.setData({ syncing: false, scheduled: false });
    };
    await finish().catch(finish);
    controller.updateStatus();
    if (!dryRun) await reportSyncOutcome(id, provider, outcome);
  }
}
// The toolbar popup can disappear as soon as the OAuth window gains focus.
controller.reconnectDrive = async id => {
  if (!(await unlocked())) throw Error("SyncProfilesLocked");
  if (reconnecting.has(id) || active.has(id)) throw Error("SyncProfileBusy");
  reconnecting.add(id);
  let retry, checkOnly;
  try {
    const profile = (await Account.get(id)).getData();
    if (profile.type !== "google-drive") throw Error("SyncProfileChanged");
    if (profile.syncing || profile.scheduled) throw Error("SyncProfileBusy");
    const {oauthClients:oauth} = await configuration();
    const state = await storage.load(id);
    const fileId = state?.fileId || state?.journal?.before?.id;
    const oldScope = await fingerprint(profileScope(profile,oauth));
    let credentials;
    try {credentials = await authorizeDrive(chrome,undefined,fileId);}
    catch (error) {
      const failure=Error(error?.message==="SyncGoogleFileUnavailable" ? error.message : "SyncGoogleLoginFailed");
      failure.driveAuth=diagnostic(error?.driveAuth);
      throw failure;
    }
    const newScope = await fingerprint(profileScope({...profile,refreshToken:credentials.refresh_token},oauth));
    if (!(await unlocked())) throw Error("SyncProfilesLocked");
    const authFailure = isDriveAuthError(profile,uiMessages);
    await profiles.reconnectDrive(id,profile,credentials,oauth,{oldScope,newScope,fileId,authFailure});
    // A sign-in from settings must not clear or replay an unrelated failure.
    retry = fileId && authFailure && !state.journal;
    checkOnly = profile.notifyOnly;
  } finally {
    reconnecting.delete(id);
    await controller.updateStatus();
  }
  if (retry) return checkOnly ? controller.checkAccount(id) : controller.syncAccount(id);
};
function enqueue(id, strategy, dryRun) {
  if (reconnecting.has(id)) return;
  if (active.has(id)) {
    const current = active.get(id);
    if (
      (!dryRun && current.dryRun) ||
      (!dryRun && strategy !== current.strategy)
    ) {
      return current.promise
        .catch(() => {})
        .then(() => enqueue(id, strategy, dryRun));
    }
    return current.promise;
  }
  const abort = new AbortController();
  const promise = queue
    .catch(() => {})
    .then(() => execute(id, strategy, abort, dryRun));
  active.set(id, { abort, promise, dryRun, strategy });
  queue = promise;
  promise.finally(() => active.delete(id)).catch(() => {});
  return promise;
}
controller.syncAccount = async (id, strategy, force) => {
  if (!(await unlocked())) return;
  const account = await Account.get(id);
  if (!(await supported(account))) return;

  return enqueue(id, strategy, false);
};
controller.checkAccount = async (id) => {
  if (!(await unlocked())) return;
  const account = await Account.get(id);
  if (!(await supported(account))) return;

  return enqueue(id, undefined, true);
};
let reloadTimer;
function requestReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (active.size || moduleOperations) requestReload();
    else chrome.runtime.reload();
  }, 500);
}
controller.settingsHistory = async id => {
  if (!(await unlocked())) throw Error("SyncProfilesLocked");
  const profile = (await Account.get(id)).getData();
  if (profile.localRoot !== "settings" && !profile.includeSettings) return [];
  const state = await storage.load(id);
  const scope = await fingerprint(profileScope(profile,(await configuration()).oauthClients));
  const history = profile.localRoot === "settings" ? state : state?.embedded;
  return state?.scope === scope ? (history?.backups || []).map(({id,at})=>({id,at})).reverse() : [];
};
controller.receivedProfiles = async () => {
  if (!(await unlocked())) throw Error("SyncProfilesLocked");
  return listReceived(chrome);
};
controller.addReceivedProfile = async key => {
  if (!(await unlocked())) throw Error("SyncProfilesLocked");
  const draft = await received(chrome,key);
  return profiles.createReceived(draft,key);
};
controller.restoreSettings = async (id,entryId) => {
  await controller.assertOwnSyncIdle(id);
  const account = await Account.get(id);
  if ((account.getData().localRoot !== "settings" && !account.getData().includeSettings) || active.size) throw Error("SyncProfileBusy");
  const abort = new AbortController();
  const promise = queue.catch(()=>{}).then(async () => {
    const input = await options(account,abort.signal);
    try {
      await input.validate();
      await account.setData({enabled:false,syncOnStartupEnabled:false,syncIntervalEnabled:false,scheduled:false,checkScheduled:false});
      const scope = await fingerprint(profileScope(input.profile,input.oauth));
      if (await require("./settings.cjs").restore(input,entryId,scope)) requestReload();
      await account.setData({pendingChanges:null,error:null,errorCode:null});
      await controller.updateStatus();
    } finally {await input.client?.close?.();}
  });
  active.set(id,{abort,promise});
  queue = promise;
  try { await promise; } finally {active.delete(id);}
};
async function pauseJournal(id) {
  const state = await storage.load(id);
  if (state?.journal && !state.journal.paused) {
    state.journal.paused = true;
    await storage.save(id, state);
  }
}
controller.cancelSync = async (id, keepEnabled) => {
  active.get(id)?.abort.abort();
  // Also clear the profile timer when recovery is scheduled but not running yet.
  await originalCancel(id, keepEnabled);
  await pauseJournal(id);
};
controller.assertOwnSyncIdle = async (id) => {
  if (!(await unlocked()) || active.has(id) || reconnecting.has(id)) throw new Error("SyncProfileBusy");
};
controller.resetOwnSync = async (id) => {
  await controller.assertOwnSyncIdle(id);
  const state = await storage.load(id);
  if (state)
    await storage.save(id, {
      schema: 1,
      scope: state.scope,
      leaseOwner: state.leaseOwner,
      backups: state.backups || [],
      embedded: state.embedded ? {backups:state.embedded.backups} : undefined,
      migrationBackup: state.migrationBackup,
      history: state.history || [],
    });
};
// Legacy caches do not track IDs created by the new core. Use its own mapping
// to schedule removed/moved-out items as well as the inherited live-tree checks.
const previousChange = controller.onchange.bind(controller);
const changed = new Set();
let changeTimer;
async function retryRead(read) {
  try { return await read(); }
  catch { return read(); }
}
async function flushChanges() {
  const lock = await retryRead(configuration);
  if (lock.accountsLocked) {
    changed.clear();
    return;
  }
  if (!controller.enabled) {
    changeTimer = setTimeout(() => flushChanges().catch(() => {}), 500);
    return;
  }
  const accounts = await retryRead(() => Account.getAllAccounts());
  const ids = [...changed];
  changed.clear();
  for (const account of accounts) {
    const data = account.getData();
    if (!usesOwnEngine(data) || !data.enabled || data.syncing || data.localRoot==="tabs") continue;
    try {
      const state = await retryRead(() => storage.load(account.id));
      if (ids.some((id) => state?.mapping?.[id]))
        controller.scheduleSyncOrCheck(account, true);
    } catch {
      Logger.log("Super Sync: bookmark mapping unavailable");
    }
  }
}
controller.onchange = async (id, details) => {
  changed.add(String(id));
  try {
    await previousChange(id, details);
  } finally {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => flushChanges().catch(() => {}), 250);
  }
};
async function recoverPending() {
  const lock = await configuration();
  if (lock.accountsLocked || unlockingProfiles) return;
  for (const account of await Account.getAllAccounts()) await supported(account);
  for (const account of await Account.getAllAccounts()) {
    if (!usesOwnEngine(account.getData())) continue;
    // Only the journal flag is needed here. Opening every sealed backup at
    // startup would let a single unreadable backup block unrelated profiles.
    const name = key(account.id);
    const journal = (await chrome.storage.local.get(name))[name]?.journal;
    if (journal && !journal.paused)
      await account.setData({ scheduled: true });
  }
  // Arm the startup timer only once all journal reads have succeeded.
  await controller.onLoad();
}
controller.unlock = async (...args) => {
  unlockingProfiles = true;
  try {
    const result = await originalUnlock(...args);
    unlockingProfiles = false;
    await recoverPending();
    return result;
  } finally {
    unlockingProfiles = false;
  }
};
const ensureReady = controller.start(recoverPending);
function settingsChanged(changes,area) {
  if (!["sync","local"].includes(area)) return;
  const preferencesChanged = require("./settings.cjs").matches(changes,area);
  const bookmarksChanged = area === "local" && bookmarkMetadataChanged(changes);
  if (!preferencesChanged && !bookmarksChanged) return;
  ensureReady().then(async () => {
    if (!(await unlocked())) return;
    for (const account of await Account.getAllAccounts()) {
      const data = account.getData();
      const syncPreferences = preferencesChanged && (data.localRoot === "settings" || data.includeSettings);
      const syncBookmarks = bookmarksChanged && data.localRoot && !["settings","tabs"].includes(data.localRoot);
      if ((syncPreferences || syncBookmarks) && data.enabled && isSupportedProvider(data.type))
        controller.scheduleSyncOrCheck(account);
    }
  }).catch(()=>Logger.log("Super Sync: settings scheduling failed"));
}
if (globalThis.SuperModuleHost) SuperModuleHost.event("sync","storage.onChanged",settingsChanged);
else chrome.storage.onChanged?.addListener(settingsChanged);
globalThis.SuperPreferences.locale.get().then(locale=>i18n.setLocales([locale]));
globalThis.SuperPreferences.locale.watch((locale) => {
  i18n.setLocales([locale]);
  return i18n.load();
});
let moduleOperations = 0;
for (const name of ['syncAccount','checkAccount','reconnectDrive']) {
  const operation = controller[name].bind(controller);
  controller[name] = async (...args) => {
    if (globalThis.SuperModuleHost && !SuperModuleHost.isEnabled('sync')) return;
    moduleOperations++;
    try {return await operation(...args);} finally {moduleOperations--;}
  };
}
globalThis.SuperModuleHost?.onStop('sync', async () => {
  await ensureReady().catch(()=>{});
  if (moduleOperations || active.size) throw Error('ModuleSyncBusy');
  const enabled = controller.enabled;
  controller.enabled = false;
  controller.stopTimers();
  clearTimeout(changeTimer);changed.clear();
  return () => {controller.enabled = enabled;};
});
export { controller };
