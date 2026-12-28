const {categories, selectCategories, validPassphrase, validSettingsFile} = require("../settings-profile.cjs");
const {encode, decode, fingerprint} = require("./crypto.cjs");
const {fail, LIMITS} = require("./tree.cjs");
const {merge, equal, samePosition} = require("./settings-merge.cjs");
const newtab = require("./settings-newtab.cjs");
const credentials = require("./settings-credentials.cjs");
const registry = require("./settings-registry.cjs");
const preferences = [registry, newtab, require("./settings-images.cjs")];
const adapters = [...preferences, credentials];
const matches = (changes, area) => adapters.some(adapter => adapter.matches(changes, area));
const pick = (data, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(data,k)).map(k => [k,data[k]]));
const record = v => !!v && typeof v === "object" && !Array.isArray(v);
function validateData(data) {
  if (!record(data) || Object.keys(data).some(k => !categories.includes(k) || !record(data[k])))
    fail("SyncSettingsInvalid");
  for (const adapter of adapters) adapter.validate(data);
  return data;
}
async function read(api, keys) {
  const data = {};
  for (const adapter of adapters) Object.assign(data, await adapter.read(api, keys));
  return validateData(pick(data, keys));
}
function parse(text) {
  try {
    const doc = JSON.parse(text, (key,value) => {
      if (["__proto__","prototype","constructor"].includes(key)) fail("SyncSettingsInvalid");
      return value;
    });
    if (doc.format !== "super-settings" || doc.version !== 1) fail("SyncSettingsInvalid");
    return validateData(doc.data);
  } catch { fail("SyncSettingsInvalid"); }
}
function checkConsent(profile, before, after) {
  if (profile.settingsConsent !== true &&
      (!equal(before.cleanup,after.cleanup) || !equal(before.vpn,after.vpn) ||
       before.modules?.cleanup !== after.modules?.cleanup || before.modules?.vpn !== after.modules?.vpn)) fail("SyncSettingsConsent");
}
function backup(state, data) {
  const entry = {id:crypto.randomUUID(),at:Date.now(),data};
  state.backups = [...(state.backups || []),entry].slice(-5);
}
async function apply(api, before, target, check, acceptSettingsChange) {
  const write = () => applySettings(api,before,target,check,acceptSettingsChange);
  const locks = globalThis.navigator?.locks;
  const withGallery = () => Object.hasOwn(target,"images") && locks
    ? locks.request("superNewtab:gallery",write) : write();
  // Use the same queue as list edits and scans, including the final snapshot check.
  return locks && !equal(before.cleanup,target.cleanup)
    ? locks.request("super-extension:popup-settings",withGallery) : withGallery();
}

async function applySettings(api, before, target, check, acceptSettingsChange) {
  const keys = Object.keys(target);
  await check();
  if (!equal(await read(api,keys),before)) fail("SyncSettingsChanged");
  const changed = keys.filter(k=>!equal(before[k],target[k]));
  if (changed.includes("newtab") && keys.includes("images")) changed.push("images");
  if (!changed.length) return false;
  const {staged,commit} = newtab.stageRepositoryRemovals(api,before,target);
  const write = async data => {
    for (const adapter of preferences) await adapter.apply(api,pick(data, changed),{staging:true});
  };
  let resumeVpn, rollbackCredentials;
  if (before.modules?.vpn !== false && target.modules?.vpn === false) {
    try { resumeVpn = await globalThis.SuperModuleHost?.prepareSyncedVpnDisable?.(); }
    catch { fail("SyncSettingsVpnStop"); }
  }
  try {
    await write(staged);
    if (changed.includes("credentials")) rollbackCredentials = await credentials.apply(api,staged,before.credentials || {});
    if (!equal(await read(api,keys),staged)) fail("SyncSettingsChanged");
    await acceptSettingsChange?.(before,target);
    await commit?.();
  } catch (error) {
    try {
      try { await rollbackCredentials?.(); }
      finally { await write(before); }
    } catch { fail("SyncSettingsRecovery"); }
    finally { resumeVpn?.(); }
    throw error;
  }
  return changed.includes("modules") || registry.runtimeChanged(before.vpn,target.vpn);
}
async function restore({api,profile,id,storage,validate,acceptSettingsChange,updatedScope},entryId,scope) {
  const state = await storage.load(id);
  const history = profile.localRoot === "settings" ? state : state?.embedded;
  const entry = history?.backups?.find(b=>b.id===entryId);
  if (!entry || state.scope!==scope || (profile.localRoot!=="settings" && (!profile.includeSettings || state.journal))) fail("SyncSettingsRecovery");
  const target = credentials.portable(validateData(pick(entry.data,selectCategories(profile.settingsCategories))));
  const keys = Object.keys(target);
  if (!keys.length) fail("SyncSettingsRecovery");
  const before = await read(api,keys);
  if (target.credentials) {
    if (before.credentials?.profiles) target.credentials.profiles = before.credentials.profiles;
    else delete target.credentials.profiles;
  }
  checkConsent(profile,before,target);
  await validate();
  backup(history,before);
  await storage.save(id,state);
  const reload = await apply(api,before,target,validate,acceptSettingsChange);
  state.scope = updatedScope?.() || scope;
  state.journal = null;
  await storage.save(id,state);
  return reload;
}
async function syncSettings({api,profile,id,client,storage,scope,signal,validate,acceptSettingsChange,updatedScope,progress,dryRun}) {
  const requestedKeys = selectCategories(profile.settingsCategories);
  const password = profile.type==="git" ? profile.passphrase : profile.password;
  const name = profile.bookmark_file;
  if (!validSettingsFile(name,profile.type) || !validPassphrase(password)) fail("SyncSettingsInvalid");
  const check = async () => {
    if (signal?.aborted) fail("SyncCancelled");
    await validate();
  };
  await check();
  let state = await storage.load(id);
  if (state?.schema && state.schema!==1) fail("SyncUnsupportedState");
  if (state?.scope !== scope) {
    if (state?.journal) fail("SyncProfileChanged");
    state = {schema:1,scope,backups:[],leaseOwner:state?.leaseOwner};
  }
  const file = await client.read(name);
  if (state.fileId && file.id!==state.fileId) fail("SyncRemoteReplaced");
  const pending = state.journal;
  const resumeSubset = pending?.keys?.length < requestedKeys.length &&
    pending.keys.every(key=>requestedKeys.includes(key)) &&
    pending.digest === await fingerprint(file.content || "") &&
    (!profile.strategy || profile.strategy === "default");
  const keys = resumeSubset ? pending.keys : requestedKeys;
  const plan = await prepare({api,keys,file,password,name,profile,state,dryRun});
  const {stats,upload,resumed,before,target,payload,merged} = plan;
  if (dryRun) return stats;
  const fileId = file.exists ? file.id : await client.generateId();
  await check();
  if (stats.local || upload) {
    if (!resumed) backup(state,before);
    state.journal = {keys,before,target,digest:await fingerprint(payload)};
    await storage.save(id,state);
    await progress(0.4);
    if (!equal(await read(api,keys),before)) fail("SyncSettingsChanged");
    await check();
    if (upload) await client.write(file,payload,name,fileId,async()=>{await check();});
    const confirmed = await client.read(name,{id:fileId,content:payload});
    if (!confirmed.exists || confirmed.id!==fileId || confirmed.content!==payload) fail("SyncRecoveryConflict");
    state.journal.applying = true;
    await storage.save(id,state);
  }
  await progress(0.8);
  const reload = await apply(api,before,target,check,acceptSettingsChange);
  state.scope = updatedScope?.() || scope;
  // Keep the last common snapshot for temporarily unselected categories.
  state.base = {...state.base,...pick(merged,keys)};
  state.fileId = fileId;
  state.journal = null;
  state.completedAt = Date.now();
  await storage.save(id,state);
  return {...stats,reload};
}
async function prepare({api,keys,file,password,name,profile,state,dryRun}) {
  const original = file.exists ? parse(await decode(file.content,password,name)) : {};
  const remote = credentials.portable(original);
  const before = await read(api,keys);
  const direction = {overwrite:"push",slave:"pull",default:"sync"}[profile.strategy || "default"];
  if (!direction || (direction==="pull" && !file.exists)) fail("SyncSettingsInvalid");
  // Resume an accepted upload without overwriting a concurrent remote edit.
  const pending = state.journal;
  const resumed = pending && pending.digest === await fingerprint(file.content || "");
  let merged;
  if (resumed && direction==="sync") {
    if (!equal(keys,pending.keys) || (!equal(before,credentials.portable(pending.before)) && !equal(before,credentials.portable(pending.target))))
      fail("SyncSettingsRecovery");
    merged = remote;
  } else {
    if (pending?.applying && direction==="sync") fail("SyncSettingsRecovery");
    merged = validateData(merge(credentials.portable(state.base) || {},before,remote,keys,direction));
  }
  const reading = merged.reading;
  if (reading && merged.credentials?.repositories) {
    merged.credentials.repositories = Object.fromEntries(Object.entries(merged.credentials.repositories)
      .filter(([repo]) => reading[repo + ":repository"]?.restricted === true));
    if (!Object.keys(merged.credentials.repositories).length) delete merged.credentials.repositories;
  }
  if (merged.images && before.images?.stored && !Object.hasOwn(merged.images,"stored"))
    merged.images = {...merged.images,stored:before.images.stored};
  const background = (merged.newtab ?? before.newtab)?.background;
  if (background?.key === "background/image" && merged.images?.stored?.[background.id]) {
    const {[background.id]:active,...stored} = merged.images.stored;
    merged.images = {...merged.images,gallery:merged.images.gallery || active,stored};
  }
  const target = {...before,...pick(merged,keys)};
  // Preserve this screen's measurements without rewriting the remote copy.
  if (direction === "sync" && !resumed && target.reading) {
    target.reading = {...target.reading};
    for (const [key,value] of Object.entries(target.reading)) {
      if (key.includes(":position:") && samePosition(value,before.reading[key]))
        target.reading[key] = before.reading[key];
    }
  }
  const stats = {
    local:keys.filter(k=>!equal(before[k],target[k])).length,
    server:keys.filter(k=>!equal(remote[k],merged[k])).length || Number(original!==remote && direction!=="pull"),
    initial:!state.base
  };
  if (dryRun) return {stats};
  checkConsent(profile,before,target);
  const upload = direction!=="pull" && (!file.exists || original!==remote || !equal(remote,merged));
  const payload = upload ? await encode(JSON.stringify({format:"super-settings",version:1,data:merged}),password) : file.content;
  if (new TextEncoder().encode(payload).length > LIMITS.bytes) fail("SyncFileTooLarge");
  return {stats,upload,resumed,before,target,payload,merged};
}
module.exports = {syncSettings,restore,matches,read,parse,prepare,apply,backup,checkConsent};
