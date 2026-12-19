const {deviceVault} = require("../../credential-vault.cjs");
const {equal} = require("./settings-merge.cjs");
const profiles = require("./settings-profiles.cjs");

const google = "superSync:oauthClients";
const spotify = "bookmarkMap:spotify";
const providers = "superNewtab:imageProviders";
const vaultPrefix = "githubVault:";
const repoPrefix = "bm.github.";
const repoPattern = /^[a-z0-9_-]+\/[a-z0-9_.-]+$/;
const googleFields = ["googleClientId", "googleClientSecret"];
const providerNames = ["giphy", "unsplash"];
const locked = (name, task) => globalThis.navigator?.locks ? navigator.locks.request(name, task) : task();
const repoKey = repo => repoPrefix + repo + ":repository";
const repoId = id => repoPattern.test(id) && !/\/\.+$/.test(id);
const text = value => typeof value === "string" && value.length <= 4096 && !value.includes("\0");
const clientId = value => value === "" || /^[a-f\d]{32}$/i.test(value);

function fields(value, names, test) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([key,item]) => names(key) && test(item));
}
function check(condition) {
  if (!condition) throw Object.assign(Error("SyncSettingsInvalid"),{code:"SyncSettingsInvalid"});
}
function validate(data) {
  if (!Object.hasOwn(data,"credentials")) return;
  const {credentials} = data;
  check(fields(credentials, key => ["google","spotify","images","repositories","profiles"].includes(key), () => true));
  if (Object.hasOwn(credentials,"google")) check(fields(credentials.google, key => googleFields.includes(key), text));
  if (Object.hasOwn(credentials,"spotify")) check(typeof credentials.spotify === "string" && clientId(credentials.spotify));
  if (Object.hasOwn(credentials,"images")) check(fields(credentials.images, key => providerNames.includes(key), text));
  if (Object.hasOwn(credentials,"repositories")) check(fields(credentials.repositories, repoId, value => text(value) && value.length > 0));
  if (Object.hasOwn(credentials,"profiles")) profiles.verifyCatalog(credentials.profiles);
}
function populated(data, names) {
  return Object.fromEntries(names.filter(key => data?.[key]).map(key => [key,data[key]]));
}
const vault = api => deviceVault("super-github-vault",api.indexedDB || globalThis.indexedDB);

async function read(api, categories) {
  if (!categories.includes("credentials")) return {};
  const area = api.storage.local;
  const keys = area.getKeys ? await area.getKeys() : null;
  const repoKeys = keys?.filter(key=>key.startsWith(vaultPrefix) || (key.startsWith(repoPrefix) && key.endsWith(":repository")));
  const values = await area.get(repoKeys ? [google,spotify,providers,profiles.accountsKey,profiles.cacheKey,profiles.lockedKey,...repoKeys] : null);
  const credentials = {};
  const client = populated(values[google],googleFields);
  const images = populated(values[providers],providerNames);
  if (Object.keys(client).length) credentials.google = client;
  if (values[spotify]?.clientId) credentials.spotify = values[spotify].clientId;
  if (Object.keys(images).length) credentials.images = images;
  const catalog = await profiles.collect(api,values);
  if (Object.keys(catalog).length) credentials.profiles = catalog;
  for (const [key,value] of Object.entries(values)) {
    if (!key.startsWith(vaultPrefix) || !value) continue;
    const repo = key.slice(vaultPrefix.length);
    if (!repoId(repo) || !values[repoKey(repo)]?.restricted) continue;
    const token = await vault(api).open(repo,value);
    (credentials.repositories ||= {})[repo] = token;
  }
  const result = {credentials};
  validate(result);
  return result;
}

async function apply(api, data, before) {
  if (!Object.hasOwn(data,"credentials")) return;
  validate(data);
  const {credentials} = data, area = api.storage.local;
  const nextRepos = credentials.repositories || {}, previousRepos = before.repositories || {};
  const repos = [...new Set([...Object.keys(nextRepos), ...Object.keys(previousRepos)])]
    .filter(repo => nextRepos[repo] !== previousRepos[repo]).sort();
  const locks = [google,spotify,providers,profiles.accountsKey,...repos.map(repoKey)];
  const withLocks = (task,index=0) => index===locks.length ? task() : locked(locks[index],()=>withLocks(task,index+1));
  return withLocks(async () => {
    if (!equal((await read(api,["credentials"])).credentials,before))
      throw Object.assign(Error("SyncSettingsChanged"),{code:"SyncSettingsChanged"});
    const grant = spotify + "Grant";
    const original = await area.get([google,spotify,grant,providers,profiles.accountsKey,profiles.cacheKey,profiles.lockedKey,
      ...repos.flatMap(repo=>[repoKey(repo),vaultPrefix+repo])]);
    const patch = await profiles.changes(api,original,before.profiles,credentials.profiles);
    if (!equal(credentials.google,before.google))
      patch[google] = {...original[google],...Object.fromEntries(googleFields.map(key=>[key,credentials.google?.[key] || ""]))};
    if (credentials.spotify !== before.spotify) {
      patch[spotify] = {...original[spotify],clientId:credentials.spotify || "",session:crypto.randomUUID(),requiresLogin:false};
      patch[grant] = null;
    }
    if (!equal(credentials.images,before.images))
      patch[providers] = {...original[providers],...Object.fromEntries(providerNames.map(key=>[key,credentials.images?.[key] || ""]))};
    const localVault = vault(api);
    for (const repo of repos) {
      const token = nextRepos[repo];
      if (token) check(original[repoKey(repo)]?.restricted === true);
      patch[vaultPrefix+repo] = token ? await localVault.seal(repo,token) : null;
    }
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const restorePrevious = async () => {
      const current = await area.get(keys);
      const restore = keys.filter(key=>equal(current[key],patch[key]));
      const set = restore.filter(key=>Object.hasOwn(original,key));
      const remove = restore.filter(key=>!Object.hasOwn(original,key));
      if (set.length) await area.set(Object.fromEntries(set.map(key=>[key,original[key]])));
      if (remove.length) await area.remove(remove);
    };
    // A single write commits credential changes together under their native locks.
    try { await area.set(patch); }
    catch (error) { await restorePrevious(); throw error; }
    return () => withLocks(restorePrevious);
  });
}

function matches(changes, area) {
  return area === "local" && (Object.hasOwn(changes,google) || Object.hasOwn(changes,providers) ||
    profiles.edited(changes[profiles.accountsKey]) ||
    changes[spotify]?.newValue?.clientId !== changes[spotify]?.oldValue?.clientId ||
    Object.keys(changes).some(key => key.startsWith(vaultPrefix)));
}

module.exports = {read,validate,apply,matches};
