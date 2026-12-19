"use strict";

// Project the dashboard's known settings without exporting the entire storage area.
const config = "tabliss/config/";
const mapPrefix = "superBookmarkMap/";
const spotifyKey = "bookmarkMap:spotify";
const github = "bm.github.";
const styleKey = github + "style";
const progress = /^(?:recent|[\w-]+\/[\w.-]+:(?:repository|stars|last|position:[^\0]{1,4096}))$/;
const fail = () => { throw Object.assign(new Error("SyncInvalidFile"), { code: "SyncInvalidFile" }); };
const object = value => !!value && typeof value === "object" && !Array.isArray(value);
const bool = value => typeof value === "boolean";
const str = value => typeof value === "string" && value.length <= 8192;
const num = Number.isFinite;
const range = (min,max) => v => num(v) && v >= min && v <= max;
const int = max => v => Number.isInteger(v) && v >= 0 && v <= max;
const one = (...options) => v => options.includes(v);
const array = valid => value => Array.isArray(value) && value.every(valid);
const zone = value => {
  if (value === null || value === "") return true;
  if (!str(value)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone:value }); return true; } catch { return false; }
};
function fields(value, rules, required = []) {
  if (!object(value) || required.some(key => !Object.hasOwn(value, key))) return false;
  return Object.entries(value).every(([key, v]) => Object.hasOwn(rules,key) && rules[key](v));
}
const project = (value, rules) => Object.fromEntries(Object.keys(rules)
  .filter(k => Object.hasOwn(value,k)).map(k => [k,value[k]]));
const mapRules = {
  openOnNewTab:bool, pointerSpeed:int(200), "appearance/blur":int(24),
  "appearance/opacity":int(100), "appearance/hideWidgets":bool,
};
const spotifyRules = { enabled:bool, albumBackground:bool };
const readerRules = {
  theme:one("map","dark","light"), size:range(14,36), spacing:range(1.2,2.4),
  width:range(460,1000), step:one("line","paragraph"), proportional:bool,
  focusLines:bool, compact:bool,
};
function validEntry(key,value) {
  if (!progress.test(key)) return false;
  if (key === "recent") return Array.isArray(value) && value.length <= 8 &&
    value.every(repo => typeof repo === "string" && /^[\w-]+\/[\w.-]+$/.test(repo));
  if (key.endsWith(":repository") && !key.includes(":position:")) {
    return /^[a-z0-9_-]+\/[a-z0-9_.-]+:repository$/.test(key) && !/\/\.+:repository$/.test(key) &&
      fields(value,{name:v=>str(v) && v.length>0 && v.length<=100,favorite:bool,restricted:bool},["name","favorite","restricted"]);
  }
  if (key.includes(":position:")) return fields(value,{
    block:int(1e7), anchor:Number.isInteger, offset:num, character:int(1e8),
    inset:num, edge:one("start","end"),
  },["block","anchor","offset"]);
  return key.endsWith(":last") ? str(value) : array(str)(value);
}
const link = v => {
  if (!str(v)) return false;
  try {
    const url = new URL(v);
    return ["https:","http:","mailto:","ftp:","chrome:","edge:","file:","chrome-extension:"].includes(url.protocol)
      && !url.username && !url.password && ![...url.searchParams.keys()].some(k => /token|password|api[_-]?key|secret|signature/i.test(k));
  } catch { return false; }
};
const linkEntry = v => fields(v,{url:link,icon:str,name:str},["url"]);
const dataRules = {
  "background/colour":{ colour:str },
  "background/gradient":{ type:one("linear-gradient","radial-gradient"),from:str,to:str,angle:num },
  "background/giphy":{ tag:str,expand:bool,nsfw:bool },
  "background/unsplash":{ by:str, timeout:num, paused:bool, featured:bool, topics:str, collections:str, search:str },
  "background/image":{},
  "widget/bookmark-map":{},
  "widget/css":{input:v => typeof v === "string" && v.length <= 1024 * 1024},
  "widget/github":{ username:str, showSummary:bool },
  "widget/greeting":{ name:str },
  "widget/ipInfo":{ refreshInterval:num,displayCity:bool,displayCountry:bool },
  "widget/links":{ links:array(linkEntry),
    columns:int(100),visible:bool, linkOpenStyle:bool },
  "widget/literature-clock":{ showBookAndAuthor:bool, centerText:bool },
  "widget/message":{ messages:array(str) },
  "widget/nba":{ teams:array(str), displayLogo:bool },
  "widget/notes":{ notes:array(v => fields(v,{contents:str},["contents"])) },
  "widget/quote":{ category:str },
  "widget/search":{ searchEngine:str, suggestionsEngine:str, suggestionsQuantity:num },
  "widget/time":{ name:str, timeZone:zone, mode:one("digital","analogue"), hour12:bool,
    showDayPeriod:bool, showSeconds:bool, showMinutes:bool, showDate:bool },
  "widget/todo":{ show:num, keyBind:str, items:array(v => fields(v,
    {id:str,contents:str,completed:bool},["id","contents","completed"])) },
  "widget/weather":{ name:str,latitude:range(-90,90),longitude:range(-180,180),
    showDetails:bool,units:one("auto","si","us") },
  "widget/workHours":{ days:array(int(6)),startTime:str,endTime:str },
};
const basics = { focus:bool,timeZone:zone };
const widgetDisplay = {
  colour:str, fontFamily:str, fontSize:num, fontWeight:num,
  position:v => str(v) && /^(top|middle|bottom)(Left|Centre|Right)$/.test(v),
};
const backgroundDisplay = { luminosity:num, blur:num };
const validId = id => str(id) && /^[\w.-]{1,128}$/.test(id) && !["__proto__","prototype","constructor"].includes(id);
const configKey = key => Object.hasOwn(basics,key) || key === "background" || /^(widget|data)\/[\w.-]{1,128}$/.test(key);
function plugin(data,id) {
  const background = data.background ?? {id:"default-gradient",key:"background/gradient"};
  if (id === background.id) return background.key;
  const key = "widget/" + id;
  if (Object.hasOwn(data,key)) return data[key]?.key;
  if (id === "default-time" || id === "default-greeting") return "widget/" + id.slice(8);
}
function dashboard(data) {
  if (!object(data)) fail();
  for (const [key,value] of Object.entries(data)) {
    if (!configKey(key)) fail();
    if (Object.hasOwn(basics,key)) {
      if (!basics[key](value)) fail();
    } else if (key.startsWith("data/")) {
      const kind = plugin(data,key.slice(5));
      if (!Object.hasOwn(dataRules,kind) || !fields(value,dataRules[kind],
        kind === "widget/workHours" ? ["days","startTime","endTime"] : [])) fail();
    } else {
      const bg = key === "background";
      if (!bg && value === null) continue;
      const schema = {
        id:validId,
        key:v => str(v) && v.startsWith(bg ? "background/" : "widget/") && Object.hasOwn(dataRules,v),
        display:v => fields(v,bg ? backgroundDisplay : widgetDisplay,bg ? [] : ["position"]),
      };
      if (!bg) schema.order = int(Number.MAX_SAFE_INTEGER);
      if (!fields(value,schema,Object.keys(schema)) || (!bg &&
        (key !== "widget/" + value.id || value.id === (data.background?.id ?? "default-gradient")))) fail();
    }
  }
}
function validate(data) {
  for (const [category,rules] of Object.entries({map:mapRules,spotify:spotifyRules,reader:readerRules}))
    if (Object.hasOwn(data,category) && !fields(data[category],rules)) fail();
  if (Object.hasOwn(data,"newtab")) dashboard(data.newtab);
  if (Object.hasOwn(data,"reading") && (!object(data.reading) ||
    !Object.entries(data.reading).every(([key,v]) => validEntry(key,v)))) fail();
}
function extract(source,prefix,accept) {
  return Object.fromEntries(Object.entries(source).filter(([key]) =>
    key.startsWith(prefix) && accept(key.slice(prefix.length))).map(([key,v]) => [key.slice(prefix.length),v]));
}
function portable(source) {
  const data = extract(source,config,configKey);
  const result = {};
  for (const [key,value] of Object.entries(data)) {
    if (key.startsWith("data/")) {
      const kind = plugin(data,key.slice(5));
      if (!Object.hasOwn(dataRules,kind) || !object(value)) continue;
      const filtered = project(value,dataRules[kind]);
      if (kind === "widget/links" && Array.isArray(filtered.links)) filtered.links = filtered.links.filter(linkEntry);
      if (Object.keys(filtered).length) result[key] = filtered;
    } else if ((key.startsWith("widget/") || key === "background") && value) {
      if (!Object.hasOwn(dataRules,value.key)) continue;
      const bg = key === "background";
      result[key] = { id:value.id,key:value.key,display:project(value.display,bg ? backgroundDisplay : widgetDisplay) };
      if (!bg) result[key].order = value.order;
    }
    else result[key] = value;
  }
  return result;
}
function localKeys(categories) {
  const keys = [];
  if (categories.includes("map")) keys.push(...Object.keys(mapRules).map(k => mapPrefix + k));
  if (categories.includes("spotify")) keys.push(spotifyKey);
  if (categories.includes("reader")) keys.push(styleKey);
  return keys;
}
async function source(local,categories) {
  const keys = localKeys(categories);
  if (categories.includes("reading")) {
    if (!local.getKeys) return local.get(null);
    keys.push(...(await local.getKeys()).filter(k => k.startsWith(github) && progress.test(k.slice(github.length))));
  }
  return keys.length ? local.get(keys) : {};
}
async function read(api,categories) {
  const out = {};
  if (categories.includes("newtab")) out.newtab = portable(await api.storage.sync.get(null));
  const values = await source(api.storage.local,categories);
  if (categories.includes("map")) out.map = extract(values,mapPrefix,k => Object.hasOwn(mapRules,k));
  if (categories.includes("spotify")) out.spotify = project(values[spotifyKey] ?? {},spotifyRules);
  if (categories.includes("reader")) out.reader = project(values[styleKey] ?? {},readerRules);
  if (categories.includes("reading")) {
    out.reading = extract(values,github,k => progress.test(k));
    if (out.reading.recent && !validEntry("recent",out.reading.recent)) delete out.reading.recent;
  }
  validate(out);
  return out;
}
async function replace(area,before,after,prefix) {
  const set = {}, remove = [];
  for (const [key,value] of Object.entries(after))
    if (JSON.stringify(value) !== JSON.stringify(before[key])) set[prefix+key] = value;
  for (const key of Object.keys(before)) if (!Object.hasOwn(after,key)) remove.push(prefix+key);
  if (Object.keys(set).length) await area.set(set);
  if (remove.length) await area.remove(remove);
}
// Credentials never enter a snapshot, so rollback cannot recreate them. Keep
// each removed entry visible until its metadata and vault key can go together.
function stageRepositoryRemovals(api,before,target) {
  if (!target.reading) return {staged:target};
  const removed = Object.keys(before.reading).filter(k =>
    /^[\w-]+\/[\w.-]+:repository$/.test(k) && !Object.hasOwn(target.reading,k));
  if (!removed.length) return {staged:target};
  const reading = {...target.reading};
  for (const key of removed) reading[key] = before.reading[key];
  const keys = removed.flatMap(key => [github + key, "githubVault:" + key.slice(0,-":repository".length)]);
  return {staged:{...target,reading}, commit:()=>api.storage.local.remove(keys)};
}
async function apply(api,data,{staging=false}={}) {
  validate(data);
  const {local,sync} = api.storage;
  if (data.newtab) {
    const current = await sync.get(null);
    const before = portable(current), next = {...data.newtab};
    for (const [key,value] of Object.entries(current)) {
      const id = key.startsWith(config+"data/") && key.slice((config+"data/").length);
      if (!id || current[config+"widget/"+id]?.key !== "widget/links" || !Array.isArray(value?.links) ||
          value.links.every(linkEntry)) continue;
      // Replace the portable links in their existing slots, keeping URLs with local credentials here.
      const incoming = [...(next["data/"+id]?.links || [])];
      const links = value.links.flatMap(item => linkEntry(item) ? incoming.splice(0,1) : [item]);
      next["data/"+id] = {...next["data/"+id],links:[...links,...incoming]};
      before["data/"+id] = value;
    }
    if (!data.images && before.background?.key === "background/image" && next.background?.key === "background/image"
        && before.background.id !== next.background.id)
      await require("./settings-images.cjs").copyGallery(api,before.background,next.background);
    await replace(sync,before,next,config);
  }
  const current = await source(local,Object.keys(data));
  if (data.map) await replace(local,extract(current,mapPrefix,k => Object.hasOwn(mapRules,k)),data.map,mapPrefix);
  if (data.reader) await replace(local,extract(current,github,k => k === "style"),
    Object.keys(data.reader).length ? {style:data.reader} : {},github);
  if (data.spotify) {
    // Same lock as the authorization flow. Preserve this device's current grant.
    const save = async () => {
      const existing = (await local.get([spotifyKey]))[spotifyKey] ?? {};
      const next = {...existing};
      for (const key of Object.keys(spotifyRules)) delete next[key];
      Object.assign(next,data.spotify);
      if (Object.keys(next).length) await local.set({[spotifyKey]:next});
      else if (Object.keys(existing).length) await local.remove([spotifyKey]);
    };
    if (globalThis.navigator?.locks) await navigator.locks.request(spotifyKey,save);
    else await save();
  }
  if (data.reading) {
    const reading = extract(current,github,k => progress.test(k));
    const {staged,commit} = staging ? {staged:data} : stageRepositoryRemovals(api,{reading},data);
    await replace(local,reading,staged.reading,github);
    await commit?.();
  }
}
function matches(changes,area) {
  return Object.keys(changes).some(key => {
    if (area === "sync") return key.startsWith(config) && configKey(key.slice(config.length));
    if (area !== "local") return false;
    if (key === spotifyKey) return Object.keys(spotifyRules).some(k => changes[key]?.oldValue?.[k] !== changes[key]?.newValue?.[k]);
    return key === styleKey || (key.startsWith(github) && progress.test(key.slice(github.length)))
      || (key.startsWith(mapPrefix) && Object.hasOwn(mapRules,key.slice(mapPrefix.length)));
  });
}
module.exports = {read,apply,validate,matches,stageRepositoryRemovals};
