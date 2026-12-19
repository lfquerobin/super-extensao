const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {JSDOM} = require("jsdom");
const {read,apply,matches,validate} = require("../sync/engine/settings-newtab.cjs");
function area(values = {}) {
  return {
    values,
    async get(keys) {
      return structuredClone(keys ? Object.fromEntries(keys.filter(k=>Object.hasOwn(values,k)).map(k=>[k,values[k]])) : values);
    },
    async getKeys() { return Object.keys(values); },
    async set(patch) { Object.assign(values,structuredClone(patch)); },
    async remove(keys) { for (const key of keys) delete values[key]; }
  };
}
const cfg = "tabliss/config/";
const categories = ["newtab","map","spotify","reader","reading"];
test("dashboard, map, Spotify, reader and progress travel between installations without credentials or cache", async () => {
  const a = {storage:{local:area({
    "superBookmarkMap/openOnNewTab":true,
    "superBookmarkMap/pointerSpeed":126,
    "superBookmarkMap/appearance/blur":10,
    "superBookmarkMap/openCounts":{"1":255},
    "bookmarkMap:spotify":{clientId:"secret",session:"secret",enabled:true,albumBackground:false},
    "bookmarkMap:spotifyGrant":{refresh:"secret"},
    "bm.github.style":{size:18,spacing:1.5,step:"paragraph"},
    "bm.github.private/book:stars":["a.md","b.md"],
    "bm.github.private/book:last":"b.md",
    "bm.github.private/book:position:b.md":{block:9,anchor:-10,offset:1.5},
    "bm.github.recent":["secret"],
  }),sync:area({
    [cfg+"locale"]:"en",
    [cfg+"pendingLegacyCache"]:true,
    [cfg+"background"]:{key:"background/unsplash",id:"myBG",display:{luminosity:-0.2}},
    [cfg+"data/myBG"]:{by:"official",timeout:180,apiKey:"secret"},
    [cfg+"widget/a"]:{id:"a",key:"widget/bookmark-map",order:2,display:{position:"bottomRight"}},
    [cfg+"widget/default-greeting"]:null,
    [cfg+"data/default-time"]:{hour12:true},
    [cfg+"data/unknown"]:{key:"secret"}
  })}};
  const b = {storage:{local:area({
    "superBookmarkMap/appearance/opacity":77,
    "bookmarkMap:spotify":{clientId:"own",session:"own"},
    "bookmarkMap:spotifyGrant":{refresh:"own"},
  }),sync:area({[cfg+"locale"]:"pt-BR",[cfg+"focus"]:true})}};
  const values = await read(a,categories);
  assert.doesNotMatch(JSON.stringify(values),/secret|pendingLegacyCache|openCounts|locale/);
  assert.equal(values.newtab["data/default-time"].hour12,true);
  assert.equal(values.map.pointerSpeed,126);
  assert.equal(values.reader.size,18);
  assert.equal(values.reading["private/book:position:b.md"].anchor,-10);
  await apply(b,values);
  assert.deepEqual(await read(b,categories),values);
  assert.equal(b.storage.local.values["bookmarkMap:spotify"].session,"own");
  assert.equal(b.storage.local.values["bookmarkMap:spotifyGrant"].refresh,"own");
  assert.equal(b.storage.sync.values[cfg+"locale"],"pt-BR");
  await apply(b,{reader:{},reading:{}});
  assert.deepEqual(await read(b,["reader","reading"]),{reader:{},reading:{}});
  assert.deepEqual(await read(b,["map"]),{map:values.map});
});
test("unknown keys, invalid reader settings and executable links fail before writes",async ()=>{
  for (const data of [
    {newtab:{"data/unused":{}}},
    {newtab:{"widget/x":{key:"widget/css",id:"x",display:{position:"middleLeft"},order:1},"data/x":{input:3}}},
    {newtab:{"widget/x":{key:"widget/links",id:"x",display:{position:"middleLeft"},order:1},
      "data/x":{links:[{url:"javascript:alert(0)"}]}}},
    {map:{pointerSpeed:201}}, {reader:{spacing:"1.5"}}, {reading:{"a/b:token":"private"}},
    {spotify:{session:"secret"}}, {reading:{"a/b:position:path.md":{anchor:4}}}
  ]) assert.throws(()=>validate(data),/SyncInvalidFile/);
  assert.equal(matches({"bookmarkMap:spotifyGrant":{}},"local"),false);
  assert.equal(matches({"bm.github.style":{}},"local"),true);
  assert.equal(matches({"superBookmarkMap/private/1":{}},"local"),false);
  assert.equal(matches({[cfg+"focus"]:{}},"sync"),true);
});
test("new-tab bridge migrates legacy progress, style and recent repositories and reflects remote changes", async ()=>{
  const dom = new JSDOM('<button id="super-settings"></button><div id="root"></div>',{url:"https://test.invalid",runScripts:"outside-only"});
  const w = dom.window, listeners = [],local = area();
  try {
    w.chrome = {storage:{local,onChanged:{addListener:f=>listeners.push(f)}}};
    w.SuperModules = {read:async()=>({newtab:true}),key:()=>"superModules:newtab"};
    w.localStorage.setItem("bm.github.style",'{"size":22}');
    w.localStorage.setItem("bm.github.a/b:last",'"intro.md"');
    w.localStorage.setItem("bm.github.recent",'["a/b"]');
    w.eval(fs.readFileSync(require.resolve("../newtab/loader.js"),"utf8"));
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(local.values,{"bm.github.style":{size:22},"bm.github.a/b:last":"intro.md","bm.github.recent":["a/b"]});
    for (const fn of listeners) fn({"bm.github.style":{newValue:{size:24}},"bm.github.a/b:last":{}},"local");
    assert.equal(w.localStorage.getItem("bm.github.style"),'{"size":24}');
    assert.equal(w.localStorage.getItem("bm.github.a/b:last"),null);
  } finally { w.close(); }
});

test("Links keeps addresses with local credentials and transfers the other links and custom CSS",async ()=>{
  const key = cfg+"data/a", css = cfg+"data/css";
  const privateLink = {url:"https://private.example/?token=local"};
  const savedLink = {url:"https://old.example/"};
  const widget = {id:"a",key:"widget/links",order:1,display:{position:"middleLeft"}};
  const style = {id:"css",key:"widget/css",order:2,display:{position:"topLeft"}};
  const source = {storage:{local:area(),sync:area({[cfg+"widget/a"]:widget,[cfg+"widget/css"]:style,
    [key]:{links:[privateLink,savedLink]},[css]:{input:"body { color: blue; }"}})}};
  const snapshot = await read(source,["newtab"]);
  assert.deepEqual(snapshot.newtab["data/a"].links,[savedLink]);
  assert.doesNotMatch(JSON.stringify(snapshot),/token=local/);
  snapshot.newtab["data/a"].links = [{url:"https://new.example/"}];
  await apply(source,snapshot);
  assert.deepEqual(source.storage.sync.values[key].links,[privateLink,{url:"https://new.example/"}]);
  assert.equal(source.storage.sync.values[css].input,"body { color: blue; }");
  assert.deepEqual(await read(source,["newtab"]),snapshot);
});

test("saved library entries synchronize while credentials stay bound to their device", async()=>{
  const key = "bm.github.team/project:repository", secret = "githubVault:team/project";
  const entry = {name:"Team",favorite:true,restricted:true};
  const a = {storage:{local:area({[key]:entry,[secret]:{iv:[1],data:[2]}})}};
  const b = {storage:{local:area({[secret]:{iv:[3],data:[4]}})}};
  const data = await read(a,["reading"]);
  assert.deepEqual(data,{reading:{"team/project:repository":entry}});
  assert.equal(matches({[secret]:{}},"local"),false);
  assert.equal(matches({[key]:{}},"local"),true);
  assert.throws(()=>validate({reading:{"team/project:repository":{...entry,token:"never"}}}));
  await apply(b,data);
  assert.deepEqual(b.storage.local.values[key],entry);
  assert.deepEqual(b.storage.local.values[secret].data,[4]);
  await apply(b,{reading:{}});
  assert.deepEqual(b.storage.local.values,{});
});

test("failed restores keep repository credentials local until all settings are verified", async()=>{
  const settings = require("../sync/engine/settings.cjs");
  const repo = "bm.github.team/project:repository", vault = "githubVault:team/project";
  const original = {[repo]:{name:"Team",favorite:true,restricted:true}, [vault]:{iv:[1],data:[2]}};
  const local = area(structuredClone(original)), api = {storage:{local}};
  const before = await settings.read(api,["reading","spotify"]);
  const target = {reading:{},spotify:{enabled:true}};
  const set = local.set;
  local.set = async patch => {
    if (patch["bookmarkMap:spotify"]) throw Error("quota");
    return set(patch);
  };
  await assert.rejects(settings.apply(api,before,target,async()=>{}),/quota/);
  assert.deepEqual(local.values,original);
  // A provider may acknowledge a write without the readback matching.
  local.set = async () => {};
  await assert.rejects(settings.apply(api,before,target,async()=>{}),/SyncSettingsChanged/);
  assert.deepEqual(local.values,original);
  local.set = set;
  const remove = local.remove;
  local.remove = async keys => {
    if (keys.includes(vault)) throw Error("storage unavailable");
    return remove(keys);
  };
  await assert.rejects(settings.apply(api,before,target,async()=>{}),/storage unavailable/);
  assert.deepEqual(local.values,original);
  local.remove = async keys => {
    if (keys.includes(repo)) assert.ok(keys.includes(vault));
    return remove(keys);
  };
  await settings.apply(api,before,target,async()=>{});
  assert.deepEqual(local.values,{"bookmarkMap:spotify":{enabled:true}});
});
