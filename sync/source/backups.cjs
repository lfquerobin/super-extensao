/* SPDX-License-Identifier: MPL-2.0 */
const { assertSupportedProvider } = require("../providers.cjs");

const { selectCategories, settingsPassword, validPassphrase, validOptionalPassphrase, validSettingsFile } = require("../settings-profile.cjs");
const { importId } = require("../engine/profiles.cjs");

const { addFolderPaths } = require("./backup-folders.cjs");
const { googlePair } = require("./drive-recovery.cjs");
const hasDrive = list => list.some(data => data?.type === "google-drive");

const maxBytes = 1024 * 1024;
const iterations = 600000;
const format = "super-sync";
const file = ["bookmark_file", "bookmark_file_type"];
const fields = new Map([
  ["git", ["url", "branch", ...file]],
  ["google-drive", file],
  ["dropbox", file],
  ["webdav", ["url", ...file]],
  ["s3", ["url", "region", "bucket", ...file]],
  ["nextcloud-folders", ["url", "serverRoot"]],
  ["nextcloud-bookmarks", ["url", "serverRoot"]],
  ["karakeep", ["url", "serverFolder"]],
  ["linkwarden", ["url", "serverFolder"]],
]);
const flags = ["enabled", "syncIntervalEnabled", "syncOnStartupEnabled", "nestedSync",
  "failsafe", "notifyOnly", "notificationsEnabled", "ignorePinnedTabs"];
const choices = {
  strategy: ["default", "slave", "overwrite"],
  bookmark_file_type: ["html", "xbel"],
};

function check(valid) {
  if (!valid) throw new Error("InvalidBackup");
}

function cleanUrl(value) {
  check(/^https?:\/\/[^/]/i.test(value));
  const url = new URL(value);
  url.username = url.password = url.search = url.hash = "";
  return url.href;
}

function project(data, secrets) {
  check(data && fields.has(data.type) && Object.keys(data).length <= 100);
  const result = { type: data.type };
  const portable = ["label", "strategy", ...fields.get(data.type)];
  const credentials = data.type === "git" ? ["username", "password", "passphrase", "filePassphrase"]
    : data.type === "google-drive" ? ["password", "passphrase"] : [];
  for (const key of [...portable, ...(secrets ? credentials : [])]) {
    const value = data[key];
    if (value == null) continue;
    check(typeof value === "string" && value.length <= 4096);
    if (choices[key]) check(choices[key].includes(value));
    if (key === "url") {
      result.url = cleanUrl(value);
    } else {
      // A pasted URL in a label/file name can carry the same secrets as an endpoint.
      if (!credentials.includes(key) && /:\/\/|\/\/[^/]*@/i.test(value)) continue;
      result[key] = value;
    }
  }
  if (data.type === "git") check(result.url && validOptionalPassphrase(result.filePassphrase));
  for (const key of flags) {
    if (!(key in data)) continue;
    check(typeof data[key] === "boolean");
    result[key] = data[key];
  }
  if ("syncInterval" in data) {
    check(Number.isInteger(data.syncInterval) && data.syncInterval > 0 && data.syncInterval <= 525600);
    result.syncInterval = data.syncInterval;
  }
  check(data.localRoot == null || (typeof data.localRoot === "string" && data.localRoot.length <= 256));
  if (data.localRoot === "tabs") result.localRoot = "tabs";
  if (data.includeSettings === true && data.localRoot !== "settings") {
    try { result.settingsCategories = selectCategories(data.settingsCategories); }
    catch { throw new Error("InvalidBackup"); }
    // A plain backup has no decryption key. Preserve the remote section until explicitly enabled.
    result.includeSettings = secrets && validPassphrase(settingsPassword(result));
  }
  if (data.localRoot === "settings") {
    check(validSettingsFile(result.bookmark_file, result.type));
    const key = result.type === "git" ? result.passphrase : result.password;
    check(!key || validPassphrase(key));
    result.localRoot = "settings";
    try { result.settingsCategories = selectCategories(data.settingsCategories); }
    catch { throw new Error("InvalidBackup"); }
    // Consent to apply cleanup/VPN changes is specific to each device.
  }
  return result;
}

function checkList(list) {
  check(Array.isArray(list) && list.length > 0 && list.length <= 100);
}

function prepareImport(list) {
  checkList(list);
  for (const data of list) assertSupportedProvider(data?.type);
  return list.map(data => ({
    username: "", password: "", localRoot: null,
    ...project(data, true),
    enabled: false, syncIntervalEnabled: false, syncOnStartupEnabled: false,
  }));
}

// Keep the cursor separate from the view refresh. A failed reload must never
// cause another Account.create for an already persisted profile.
async function importBatch(list, create, reload, roots = []) {
  // A distinct ID for each position preserves intentionally identical profiles.
  // Retry the same position with the same ID until its write is acknowledged.
  const pending = prepareImport(list).map((data, index) => ({
    ...data, localRoot: data.localRoot ?? roots[index] ?? null, [importId]: crypto.randomUUID(),
  }));
  const ids = [];
  let running;
  function resume() {
    return running ||= run().finally(() => { running = undefined; });
  }
  async function run() {
    let refreshed = false;
    try {
      while (ids.length < pending.length) {
        const account = await create(pending[ids.length]);
        ids.push(account.id);
      }
    } catch {
      // Refresh even a partially created batch.
    }
    try {
      await reload();
      refreshed = true;
    } catch {
      // A retry with no remaining profiles only reloads the list.
    }
    return { ids: ids.slice(), total: pending.length,
      retry: refreshed && ids.length === pending.length ? null : resume };
  }
  return resume();
}

function encode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function decode(value) {
  check(typeof value === "string");
  const binary = atob(value);
  check(btoa(binary) === value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function derive(password, salt) {
  check(typeof password === "string" && password.trim().length >= 12 && password.length <= 256);
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password),
    "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function serialize(list, password = null, clients = null, tree = null) {
  checkList(list);
  const profiles = list.map(data => project(data, password !== null));
  if (password !== null && tree) addFolderPaths(list, profiles, tree);
  const google = password !== null && hasDrive(profiles) ? googlePair(clients) : null;
  const bytes = new TextEncoder().encode(JSON.stringify(google ? { profiles, google } : profiles));
  check(bytes.length <= maxBytes);
  if (password === null) return bytes;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derive(password, salt), bytes);
  const output = new TextEncoder().encode(JSON.stringify({
    format, version: 1, iterations, salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(cipher)),
  }));
  check(output.length <= maxBytes);
  return output;
}

async function readFile(input) {
  check(Number.isInteger(input.size) && input.size > 0 && input.size <= maxBytes);
  const value = JSON.parse(await input.text());
  if (Array.isArray(value)) return value;
  check(value && value.format === format && value.version === 1 &&
    value.iterations === iterations && Object.keys(value).length === 6);
  const salt = decode(value.salt), iv = decode(value.iv), cipher = decode(value.ciphertext);
  check(salt.length === 16 && iv.length === 12 && cipher.length > 16);
  return async password => {
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await derive(password, salt), cipher);
    const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (Array.isArray(payload)) return payload;
    // Only authenticated backups can carry the shared OAuth client.
    const google = googlePair(payload?.google);
    check(google && Array.isArray(payload.profiles) && hasDrive(payload.profiles));
    prepareImport(payload.profiles);
    return { profiles: payload.profiles, google };
  };
}

module.exports = { hasDrive, serialize, readFile, importBatch, prepareImport, project };
