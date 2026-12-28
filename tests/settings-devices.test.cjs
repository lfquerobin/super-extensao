const {test} = require("node:test");
const assert = require("node:assert/strict");
const {synchronize, profileScope} = require("../sync/engine/runner.cjs");
const {encode, decode, fingerprint} = require("../sync/engine/crypto.cjs");
const {restore} = require("../sync/engine/settings.cjs");

// A conditional remote store shared by two otherwise independent installations.
// Clone every read/write, including checkpoints, so changing an in-memory object
// never acts as a successful persistence operation.
const key = "example-settings-password";
function remote(type = "google-drive") {
  let file = {exists:false, revision:0}, writes = 0;
  return {
    type,
    async read() { return structuredClone(file); },
    async generateId() { return "settings-file"; },
    async write(before, content, name, id) {
      assert.equal(name, "settings.json");
      await this.beforeWrite?.();
      if (before.revision !== file.revision) {
        const code = type === "git" ? "SyncGitRevisionChanged" : "SyncRemoteFileChanged";
        throw Object.assign(new Error(code), {code});
      }
      writes++;
      file = {exists:true, content, id, revision:file.revision+1};
      await this.afterWrite?.();
    },
    async document() { return JSON.parse(await decode(file.content, key, "settings.json")); },
    get writes() { return writes; }
  };
}

function area(values) {
  return {
    async get(keys) {
      if (keys == null) return structuredClone(values);
      if (typeof keys === "string") keys = [keys];
      const defaults = Array.isArray(keys) ? {} : keys;
      const names = Array.isArray(keys) ? keys : Object.keys(keys);
      return structuredClone({...defaults, ...Object.fromEntries(names
        .filter(name => Object.hasOwn(values,name)).map(name => [name,values[name]]))});
    },
    async set(patch) { Object.assign(values, structuredClone(patch)); },
    async remove(keys) { for (const k of [keys].flat()) delete values[k]; }
  };
}

function device(client, local = {}, settingsCategories = ["appearance"], sync = {}) {
  const api = {storage:{local:area(local), sync:area(sync)}};
  const profile = {
    type:client.type, localRoot:"settings", bookmark_file:"settings.json",
    strategy:"default", settingsCategories,
    ...(client.type === "git" ? {url:"https://example.test/repo.git", branch:"main", passphrase:key} :
      {refreshToken:"private-token", password:key})
  };
  const states = new Map();
  const storage = {
    async load(id) { return structuredClone(states.get(id)); },
    async save(id, state) { states.set(id,structuredClone(state)); }
  };
  const input = {id:"profile", profile, oauth:{googleClientId:"client"}, api, storage, client, validate:async()=>{}};
  return {
    api, local, sync, profile,
    run: (options = {}) => synchronize({...input,...options}),
    state: () => storage.load(input.id),
    restore: async id => restore(input, id, await fingerprint(profileScope(profile,input.oauth)))
  };
}

for (const type of ["google-drive", "git"]) {
  test(type + ": encrypted settings converge on two devices, preserving private and unselected data", async () => {
    const client = remote(type);
    const selected = ["appearance","autoplay","tabs","modules"];
    const a = device(client, {
      theme:"light", autoplay:{siteSettings:{"school.test":"allow"}}, tabGuard:{newTabLast:true},
      "superModules:tabs":false, "superModules:sync":false, "superModules:vpn":false,
      "superVpn:session":"private-session", lastClearTime:123, paused:true, clearCookies:true,
      "superSync:accounts":"private-profile", "superBookmarkMap/token":"private-token"
    }, selected, {"tabliss/config/locale":"en"});
    const b = device(client, {theme:"dark", "superVpn:session":"home-session"}, selected);
    await a.run();
    const file = await client.read();
    assert.doesNotMatch(file.content,/school\.test|private-|example-settings-password/);
    const doc = await client.document();
    assert.deepEqual(doc.data, {
      appearance:{theme:"light",locale:"en"}, autoplay:{siteSettings:{"school.test":"allow"}},
      tabs:{newTabLast:true}, modules:{tabs:false,vpn:false}
    });
    assert.doesNotMatch(JSON.stringify(await a.state()),/private-|example-settings-password/);
    const preview = await b.run({dryRun:true});
    assert.equal(preview.local,4);
    assert.equal(b.local.theme,"dark");
    assert.equal(await b.state(),undefined);
    b.profile.settingsConsent = true;
    assert.equal((await b.run()).reload,true);
    assert.equal(b.local.theme,"light");
    assert.equal(b.sync["tabliss/config/locale"],"en");
    assert.equal(b.local["superVpn:session"],"home-session");
    assert.equal(b.local["superModules:tabs"],false);
    assert.equal(b.local["superModules:vpn"],false);
    assert.equal(b.local.clearCookies,undefined);

    a.local.theme = "system";
    b.local.popupHeight = 480;
    a.local.autoplay.siteSettings["work.test"] = "allow";
    b.local.autoplay.siteSettings["home.test"] = "block";
    await b.run();
    await a.run();
    await b.run();
    assert.equal(b.local.theme,"system");
    assert.equal(a.local.popupHeight,480);
    assert.deepEqual(b.local.autoplay.siteSettings, {"school.test":"allow","work.test":"allow","home.test":"block"});
    assert.deepEqual(a.local.autoplay,b.local.autoplay);
    assert.equal(client.writes,3);
    assert.equal((await a.run()).server,0);
    assert.equal(client.writes,3);
  });
}

test("reselecting a category retains its baseline and adopts a one-sided edit", async () => {
  const client = remote();
  const a = device(client,{theme:"light"},["appearance","tabs"]);
  const b = device(client);
  await a.run();
  await b.run();
  a.profile.settingsCategories = ["tabs"];
  await a.run();
  b.local.theme = "system";
  await b.run();
  a.profile.settingsCategories = ["appearance","tabs"];
  await a.run();
  assert.equal(a.local.theme,"system");
});

test("encrypted dashboard converges after simultaneous edits without exposing tasks", async () => {
  const client = remote();
  const todo = "tabliss/config/data/list", hours = "tabliss/config/data/work";
  const widget = (id,key,order) => ({id,key,order,display:{position:"middleCentre"}});
  const a = device(client,{},["newtab"],{
    "tabliss/config/widget/list":widget("list","widget/todo",0),
    "tabliss/config/widget/work":widget("work","widget/workHours",1),
    [todo]:{items:[{id:"t",contents:"private-task",completed:false}]},
    [hours]:{days:[1,2],startTime:"09:00",endTime:"17:00"}
  });
  const b = device(client,{},["newtab"]);
  await a.run();
  await b.run();
  a.sync[todo].items[0].completed = true;
  b.sync[todo].items[0].contents = "private-edit";
  a.sync[hours].days = [1,3];
  b.sync[hours].days = [2,4];
  await a.run();
  await b.run();
  await a.run();
  assert.deepEqual(a.sync[todo].items,[{id:"t",contents:"private-edit",completed:true}]);
  assert.deepEqual(a.sync[hours].days,[3,4]);
  assert.deepEqual(a.sync,b.sync);
  const file = await client.read();
  assert.doesNotMatch(file.content,/private-task|private-edit|widget\/todo/);
  await b.run();
  assert.deepEqual(await client.read(),file);
});

test("a restricted profile never edits other remote categories, even with forced upload or download", async () => {
  const client = remote();
  const a = device(client,{theme:"light",tabGuard:{singleNewTab:true}},["appearance","tabs"]);
  const b = device(client,{theme:"system",tabGuard:{singleNewTab:false}});
  await a.run();
  b.profile.strategy = "overwrite";
  await b.run();
  assert.deepEqual((await client.document()).data.tabs,{singleNewTab:true});
  await a.run();
  assert.equal(a.local.theme,"system");
  b.local.theme = "light";
  b.profile.strategy = "slave";
  await b.run();
  assert.equal(b.local.theme,"system");
  assert.equal(b.local.tabGuard.singleNewTab,false);
});

test("cleanup and VPN require consent before import and restore, list deletions merge without resurrection", async () => {
  const client = remote();
  const categories = ["cleanup","vpn"];
  const a = device(client,{excludedSites:["a.test","b.test"],clearCookies:true,
    "superVpn:reconnect-fastest":{value:true}},categories);
  const b = device(client,{paused:true,pauseUntil:123},categories);
  await a.run();
  await assert.rejects(b.run(),{code:"SyncSettingsConsent"});
  assert.deepEqual(b.local,{paused:true,pauseUntil:123});
  assert.equal(client.writes,1);
  a.profile.settingsConsent = b.profile.settingsConsent = true;
  await b.run();
  assert.equal(b.local["superVpn:reconnect-fastest"].value,true);
  assert.equal(b.local.clearCookies,true);
  assert.equal(b.local.paused,true);
  const initial = (await b.state()).backups[0];
  a.local.excludedSites = ["a.test"];
  b.local.excludedSites = ["b.test"];
  await a.run();
  await b.run();
  await a.run();
  assert.deepEqual(b.local.excludedSites,[]);
  assert.deepEqual(a.local.excludedSites,[]);
  b.profile.settingsConsent = false;
  await assert.rejects(b.restore(initial.id), {code:"SyncSettingsConsent"});
  assert.equal(b.local.clearCookies,true);
});

test("conflicting edits stop before writing, directional recovery and local restoration preserve history", async () => {
  const client = remote();
  const a = device(client,{theme:"light"});
  const b = device(client);
  await a.run();
  await b.run();
  a.local.theme = "system";
  b.local.theme = "dark";
  await a.run();
  await assert.rejects(b.run(),{code:"SyncSettingsConflict"});
  assert.equal(b.local.theme,"dark");
  assert.equal(client.writes,2);
  b.profile.strategy = "slave";
  await b.run();
  assert.equal(b.local.theme,"system");
  const snapshot = (await b.state()).backups.at(-1);
  await assert.rejects(b.restore("missing"),{code:"SyncSettingsRecovery"});
  await b.restore(snapshot.id);
  assert.equal(b.local.theme,"dark");
  assert.equal((await b.state()).backups.at(-1).data.appearance.theme,"system");
  assert.equal(client.writes,2);
  b.profile.strategy = "default";
  await b.run();
  await a.run();
  assert.equal(a.local.theme,"dark");
});

test("an interrupted upload resumes after acknowledgement loss without repeating a write", async () => {
  const client = remote();
  const a = device(client,{theme:"system"});
  const b = device(client);
  client.afterWrite = () => { throw new Error("offline"); };
  await assert.rejects(a.run(),/offline/);
  assert.ok((await a.state()).journal);
  delete client.afterWrite;
  await a.run();
  assert.equal((await a.state()).journal,null);
  assert.equal(client.writes,1);
  await b.run();
  assert.equal(b.local.theme,"system");
});

test("a failed local write rolls back the other storage area and succeeds on retry", async () => {
  const client = remote();
  const a = device(client,{theme:"light"},["appearance"],{"tabliss/config/locale":"en"});
  const b = device(client,{theme:"dark"},["appearance"],{"tabliss/config/locale":"pt-BR"});
  await a.run();
  const local = b.api.storage.local;
  const set = local.set;
  local.set = async () => { local.set = set; throw new Error("quota"); };
  await assert.rejects(b.run(),/quota/);
  assert.equal(b.sync["tabliss/config/locale"],"pt-BR");
  assert.equal(b.local.theme,"dark");
  assert.ok((await b.state()).journal);
  await b.run();
  assert.equal(b.sync["tabliss/config/locale"],"en");
  assert.equal(b.local.theme,"light");
  assert.equal(client.writes,1);
});

test("local changes during upload preparation and cancellation stop before publishing", async () => {
  const client = remote();
  const a = device(client,{theme:"light"});
  await assert.rejects(a.run({progress:async value => {
    if (value === 0.4) a.local.theme = "system";
  }}),{code:"SyncSettingsChanged"});
  assert.equal(client.writes,0);
  assert.equal(a.local.theme,"system");
  await assert.rejects(a.run({signal:AbortSignal.abort()}),{code:"SyncCancelled"});
  assert.equal(client.writes,0);
  await a.run();
  assert.equal((await client.document()).data.appearance.theme,"system");
});

test("a competing Git commit causes a fresh read and three-way retry, retaining both edits", async () => {
  const client = remote("git");
  const a = device(client,{theme:"light"});
  const b = device(client);
  await a.run();
  await b.run();
  b.local.popupHeight = 470;
  a.local.theme = "system";
  client.beforeWrite = async () => {
    delete client.beforeWrite;
    await a.run();
  };
  await b.run();
  await a.run();
  assert.equal(b.local.theme,"system");
  assert.equal(a.local.popupHeight,470);
  assert.equal(client.writes,3);
});

test("wrong passphrase and encrypted malformed data cannot mutate the receiving device", async () => {
  const client = remote();
  const a = device(client,{theme:"system"});
  const b = device(client,{theme:"light"});
  await a.run();
  b.profile.password = "a-different-password";
  await assert.rejects(b.run(),{code:"SyncDecryptionFailed"});
  b.profile.password = key;
  const file = await client.read();
  const invalid = {format:"super-settings", version:1, data:{appearance:{theme:"light", token:"private"}}};
  await client.write(file, await encode(JSON.stringify(invalid),key), "settings.json", file.id);
  await assert.rejects(b.run(),{code:"SyncSettingsInvalid"});
  assert.deepEqual(b.local,{theme:"light"});
  assert.equal(client.writes,2);
});

test("all categories in one encrypted profile transfer layout, gallery, reader and Spotify preferences only", async () => {
  const {IDBFactory} = require("../newtab/node_modules/fake-indexeddb");
  const images = require("../sync/engine/settings-images.cjs");
  const {categories} = require("../sync/settings-profile.cjs");
  const {read} = require("../sync/engine/settings.cjs");
  const client = remote("git");
  const position = "bm.github.owner/book:position:one.md";
  const stars = "bm.github.owner/book:stars";
  const spotify = "bookmarkMap:spotify";
  const a = device(client,{
    theme:"light",clearCache:true,"superModules:autoplay":false,
    autoplay:{enabled:false},tabGuard:{singleNewTab:true},
    "superVpn:reconnect-fastest":{value:true},
    "superBookmarkMap/pointerSpeed":135, "superBookmarkMap/appearance/blur":12,
    "superBookmarkMap/order/10":"recursive",
    [spotify]:{enabled:true,albumBackground:true,accessToken:"private-spotify"},
    "bm.github.style":{size:21,step:"paragraph"},
    "bm.github.recent":["private-repository"],
    [position]:{block:1,anchor:12,offset:2}, [stars]:["one.md"]
  },categories,{
    "tabliss/config/background":{key:"background/image",id:"gallery-a",display:{}},
    "tabliss/config/widget/clock":{key:"widget/time",id:"clock",display:{position:"middleCentre"},order:0},
    "tabliss/config/data/clock":{hour12:false,showSeconds:true},
    "tabliss/config/data/inactive":{secret:"private-widget"}
  });
  const b = device(client,{[spotify]:{accessToken:"private-home"}},categories);
  a.api.indexedDB = new IDBFactory();
  b.api.indexedDB = new IDBFactory();
  a.profile.settingsConsent = b.profile.settingsConsent = true;
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aV8AAAAASUVORK5CYII=";
  await images.apply(a.api,{images:{gallery:[png]}});
  await a.run();
  await b.run();
  const doc = await client.document();
  assert.deepEqual(Object.keys(doc.data).sort(),[...categories].sort());
  assert.doesNotMatch(JSON.stringify(doc),/private-|recursive/);
  assert.deepEqual(await read(b.api,categories),doc.data);
  assert.deepEqual(b.local[spotify],{enabled:true,albumBackground:true,accessToken:"private-home"});
  assert.equal(b.local["superBookmarkMap/pointerSpeed"],135);
  assert.equal(b.local["bm.github.style"].step,"paragraph");
  assert.equal(b.local[position].anchor,12);
  assert.equal(b.sync["tabliss/config/data/clock"].showSeconds,true);
  assert.deepEqual(await images.read(b.api,categories),{images:{gallery:[png],stored:{}}});
  b.local[stars].push("two.md");
  a.local[stars].push("three.md");
  b.local[position].block = 2;
  a.local["bm.github.style"].size = 24;
  await a.run();
  await b.run();
  await a.run();
  assert.deepEqual(a.local[stars],["one.md","three.md","two.md"]);
  assert.equal(a.local[position].block,2);
  assert.equal(b.local["bm.github.style"].size,24);
  assert.deepEqual(await read(a.api,categories),await read(b.api,categories));
});

for (const type of ["git","google-drive"]) {
  test(type + ": toolbar and cleanup watches follow local folder identities and reset",async()=>{
    const client = remote(type), key = "cleanupWatch:excludedSites";
    const selected = ["appearance","cleanup"];
    const a = device(client,{toolbarView:"sidepanel",[key]:{id:"local-a",label:"Barra / Sites",
      recursive:true,seen:["private.test"]}},selected);
    const b = device(client,{},selected);
    const tree = (id,title) => [{id:"0",children:[{id:"1",title,folderType:"bookmarks-bar",children:[
      {id,title:"Sites",children:[{url:"https://existing.test"}]}
    ]}]}];
    a.api.bookmarks = {getTree:async()=>tree("local-a","Barra")};
    b.api.bookmarks = {getTree:async()=>tree("local-b","Bookmarks bar")};
    await a.run();
    const doc = await client.document();
    assert.deepEqual(doc.data.cleanup[key],{route:["type:bookmarks-bar","title:Sites"],recursive:true});
    assert.doesNotMatch(JSON.stringify(doc),/private.test|local-a/);
    await assert.rejects(b.run(),{code:"SyncSettingsConsent"});
    b.profile.settingsConsent=true;
    await b.run();
    assert.equal(b.local.toolbarView,"sidepanel");
    assert.equal(b.local[key].id,"local-b");
    assert.equal(b.local[key].label,"Bookmarks bar / Sites");
    assert.deepEqual(b.local[key].seen,["existing.test"]);
    assert.deepEqual(b.local.excludedSites,[]);
    b.local[key].seen.push("next.test");
    a.local.excludedSites=["keep.test"];
    await a.run(); await b.run();
    assert.deepEqual(b.local[key].seen,["existing.test","next.test"]);
    a.local.toolbarView="popup";
    a.local[key].mirror = true;
    await a.run();
    assert.doesNotMatch((await client.read()).content,/mirror|keep\.test|local-a/);
    await b.run();
    assert.equal(b.local[key].mirror,true);
    assert.equal(b.local[key].id,"local-b");
    assert.deepEqual(b.local[key].seen,["existing.test"]);
    const writes = client.writes;
    await a.run();
    assert.equal(client.writes,writes);
    a.local[key]=null;
    await a.run(); await b.run();
    assert.equal(b.local.toolbarView,"popup");
    assert.equal(b.local[key],null);
    assert.deepEqual(b.local.excludedSites,["keep.test"]);
  });
}
