// Shared by the wizard, account store, importer and worker. Empty or unknown
// selections are invalid, never an instruction to sync everything.
const categories = Object.freeze([
  "appearance", "modules", "cleanup", "autoplay", "tabs", "newtab",
  "map", "spotify", "reader", "reading", "vpn", "images", "credentials",
]);
const defaultCategories = Object.freeze(categories.filter(name => !["vpn", "images", "credentials"].includes(name)));

function invalid() {
  throw Object.assign(new Error("UiInvalidConfig"), {code: "UiInvalidConfig"});
}

function selectCategories(selection = defaultCategories) {
  if (!Array.isArray(selection) || !selection.length || selection.length > categories.length) invalid();
  const selected = categories.filter(name => selection.includes(name));
  if (selected.length !== selection.length) invalid();
  return selected;
}

function validPassphrase(value) {
  return typeof value === "string" && value.trim().length >= 12 && value.length <= 256;
}

function validOptionalPassphrase(value = "") {
  return value === "" || validPassphrase(value);
}

function settingsPassword(profile) {
  if (profile.localRoot === "settings") return profile.type === "git" ? profile.passphrase : profile.password;
  return profile.passphrase || (profile.type === "git" ? profile.filePassphrase : profile.password);
}

function validSettingsFile(name, type) {
  if (typeof name !== "string" || name.length > 4096 || !/\.json$/i.test(name) ||
      /[\\\x00-\x1f]|:\/\//.test(name)) return false;
  if (type === "google-drive") return !name.includes("/");
  return type === "git" && name.split("/").every(part =>
    part.trim() && !/^(?:\.{1,2}|\.git)$/i.test(part));
}

// A plain profile backup omits credentials. It can be imported while
// disabled, but cannot be activated or synchronized without a passphrase.
function validateSettingsProfile(data, previous, importing = false) {
  const embedded = data.localRoot !== "settings" && data.includeSettings === true;
  const key = settingsPassword(data);
  if (!embedded && !validSettingsFile(data.bookmark_file, data.type)) invalid();
  const previousKey = data.type === "git" ? previous?.passphrase : previous?.password;
  const incomplete = !key && !data.enabled && !data.syncIntervalEnabled && !data.syncOnStartupEnabled &&
    (importing || (previous?.localRoot === "settings" && !previousKey));
  if (!incomplete && !validPassphrase(key)) invalid();
  data.settingsCategories = selectCategories(data.settingsCategories);
  if (data.settingsConsent !== undefined && typeof data.settingsConsent !== "boolean") invalid();
  const targetChanged = previous && ["includeSettings","localRoot", "type", "url", "branch", "bookmark_file",
    "refreshToken", "passphrase", "password", "filePassphrase"].some(k => previous[k] !== data[k]);
  const previousSelection = previous?.settingsCategories ?? defaultCategories;
  const permissionsChanged = previous && ["cleanup", "modules", "vpn"].some(category =>
    !Array.isArray(previousSelection) || previousSelection.includes(category) !== data.settingsCategories.includes(category));
  data.settingsConsent = !importing && !targetChanged && !permissionsChanged && data.settingsConsent === true;
  return data;
}

module.exports = {categories, defaultCategories, selectCategories, validPassphrase, validOptionalPassphrase, settingsPassword, validSettingsFile, validateSettingsProfile};
