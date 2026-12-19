const {deviceVault} = require("../../credential-vault.cjs");
const {project,prepareImport} = require("../source/backups.cjs");
const {normalize} = require("./profiles.cjs");
const {equal} = require("./settings-merge.cjs");

const accountsKey = "superSync:accounts";
const cacheKey = "superSync:receivedProfiles";
const lockedKey = "superSync:accountsLocked";
const flags = ["enabled","syncIntervalEnabled","syncInterval","syncOnStartupEnabled","strategy","nestedSync",
  "notifyOnly","notificationsEnabled","failsafe","ignorePinnedTabs"];
const modes = ["all","folder","tabs","settings"];

function mode(profile) {
  if (String(profile.localRoot) === "0") return "all";
  if (["tabs","settings"].includes(profile.localRoot)) return profile.localRoot;
  return profile.localRoot ? "folder" : profile.receivedMode || "folder";
}

function portable(profile) {
  const normalized = {label:"",nestedSync:false,notifyOnly:false,notificationsEnabled:false,ignorePinnedTabs:false,
    ...normalize(profile),localRoot:mode(profile)==="settings" ? "settings" : null,includeSettings:false};
  const clean = project(normalized,true);
  delete clean.localRoot;
  delete clean.settingsCategories;
  delete clean.passphrase;
  delete clean.filePassphrase;
  clean.label ||= "";
  if (clean.type==="git") {
    clean.username ||= "";
    clean.password ||= "";
  } else delete clean.password;
  return {...clean,mode:mode(profile)};
}

function destination(profile) {
  if (!["git","google-drive"].includes(profile?.type)) return;
  try {
    const data = portable(profile);
    return JSON.stringify([data.type,data.url || "",data.branch || "",data.bookmark_file,data.mode]);
  } catch { return undefined; }
}

function verifyCatalog(catalog) {
  try {
    if (!catalog || typeof catalog !== "object" || Array.isArray(catalog) || Object.keys(catalog).length>100) throw Error();
    for (const [key,entry] of Object.entries(catalog)) {
      if (!entry || !modes.includes(entry.mode) || destination({...entry,localRoot:null,receivedMode:entry.mode})!==key) throw Error();
      if (!equal(portable({...entry,localRoot:null,receivedMode:entry.mode}),entry)) throw Error();
    }
  } catch { throw Object.assign(Error("SyncSettingsInvalid"),{code:"SyncSettingsInvalid"}); }
}

function accounts(values) {
  if (values[lockedKey]) return {};
  let source = values[accountsKey];
  for (let i=0; typeof source==="string" && i<4; i++) {
    try { source=JSON.parse(source); } catch { return {}; }
  }
  return source && typeof source === "object" && !Array.isArray(source) ? source : {};
}

const vault = api=>deviceVault("super-sync-checkpoints",api.indexedDB || globalThis.indexedDB);
async function cached(api, source) {
  return source ? JSON.parse(await vault(api).open(cacheKey,source)) : {};
}

async function collect(api, values) {
  if (values[lockedKey]) return {};
  const catalog = await cached(api,values[cacheKey]);
  for (const profile of Object.values(accounts(values))) {
    const key = destination(profile);
    if (key && !profile.receivedPending && !profile.catalogDetached) catalog[key] = portable(profile);
    else if (key && profile.catalogDetached) delete catalog[key];
  }
  return catalog;
}

function existingPatch(profile, entry) {
  const patch = Object.fromEntries(["label", ...flags].filter(key=>Object.hasOwn(entry,key)).map(key=>[key,entry[key]]));
  if (profile.type === "git") Object.assign(patch,{username:entry.username || "",password:entry.password || ""});
  return patch;
}

async function changes(api, values, before, target) {
  if (equal(before,target)) return {};
  if (values[lockedKey]) throw Object.assign(Error("SyncProfilesLocked"),{code:"SyncProfilesLocked"});
  const all = accounts(values), next = {};
  for (const [id,profile] of Object.entries(all)) {
    const key = destination(profile);
    const entry = key && target?.[key];
    if (entry && !profile.receivedPending) next[id] = {...profile,...existingPatch(profile,entry),catalogDetached:false};
    else if (key && before?.[key] && !profile.receivedPending) next[id] = {...profile,catalogDetached:true};
    else next[id] = profile;
  }
  const active = new Set(Object.values(next).filter(profile=>!profile.receivedPending).map(destination));
  const received = Object.fromEntries(Object.entries(target || {}).filter(([key])=>!active.has(key)));
  const patch = {[cacheKey]:Object.keys(received).length ? await vault(api).seal(cacheKey,JSON.stringify(received)) : null};
  if (!equal(all,next)) patch[accountsKey] = JSON.stringify(next);
  return patch;
}

async function list(api) {
  const values = await api.storage.local.get([accountsKey,cacheKey,lockedKey]);
  if (values[lockedKey]) return [];
  const existing = new Set(Object.values(accounts(values)).map(destination));
  return Object.entries(await cached(api,values[cacheKey])).filter(([key])=>!existing.has(key))
    .map(([key,entry])=>({key,label:entry.label || entry.bookmark_file,type:entry.type}));
}

async function received(api, key) {
  const values = await api.storage.local.get([accountsKey,cacheKey,lockedKey]);
  if (values[lockedKey]) throw Error("SyncProfilesLocked");
  const catalog = await cached(api,values[cacheKey]);
  if (!Object.hasOwn(catalog,key)) throw Error("SyncProfileChanged");
  const profile = catalog[key];
  const localRoot = profile.mode==="all" ? "0" : ["tabs","settings"].includes(profile.mode) ? profile.mode : null;
  const [draft] = prepareImport([{...profile,localRoot}]);
  return {...draft,localRoot,receivedMode:profile.mode,receivedPending:true};
}

function edited(change) {
  if (!change) return false;
  const snapshot = value => Object.fromEntries(Object.values(accounts({[accountsKey]:value}))
    .filter(profile=>!profile.receivedPending && !profile.catalogDetached && destination(profile))
    .map(profile=>[destination(profile),portable(profile)]));
  try { return !equal(snapshot(change.oldValue),snapshot(change.newValue)); }
  catch { return false; }
}

module.exports = {accountsKey,cacheKey,lockedKey,collect,changes,verifyCatalog,destination,existingPatch,list,received,edited};
