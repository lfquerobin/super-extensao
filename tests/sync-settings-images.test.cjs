"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {IDBFactory} = require("../newtab/node_modules/fake-indexeddb");
const images = require("../sync/engine/settings-images.cjs");
const load = require("./helpers/load-ts.cjs");
const {indexedDBPort} = load(require.resolve("../newtab/engine/browser-storage.ts"), {structuredClone});
const backgroundKey = "tabliss/config/background";
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aV8AAAAASUVORK5CYII=";
const data = {images:{gallery:[png],stored:{}}};
const background = id => ({id,key:"background/image"});

async function device(id) {
  const indexedDB = new IDBFactory();
  const config = {[backgroundKey]: background(id)};
  const api = {indexedDB,storage:{sync:{get:async () => config}}};
  const port = indexedDBPort(indexedDB, "tabliss/cache");
  await port.read();
  return {api, port, config};
}

test("Two IndexedDB devices round-trip only uploaded images, including deletion", async () => {
  const a = await device("localA"), b = await device("localB");
  const photo = new File([Buffer.from(png.split(",")[1], "base64")], "private-name.png", {type:"image/png"});
  await a.port.write([["localA",[photo]], ["remoteProvider",{token:"secret"}]]);
  await b.port.write([["weather",{cached:true}]]);
  const snapshot = await images.read(a.api, ["images"]);
  assert.deepEqual(snapshot, data);
  await images.apply(b.api, JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(await images.read(b.api, ["images"]), data);
  b.port.close();
  const reopened = indexedDBPort(b.api.indexedDB, "tabliss/cache");
  const entries = new Map(await reopened.read());
  assert.equal(entries.get("weather").cached, true);
  assert.equal(entries.get("localB")[0].type, "image/png");
  assert.equal(entries.get("localB")[0].name, undefined);
  assert.equal(entries.has("localA"), false);
  await images.apply(b.api, {images:{}});
  await images.apply(a.api, await images.read(b.api, ["images"]));
  assert.deepEqual(await images.read(a.api, ["images"]), {images:{stored:{}}});
  a.port.close();
  reopened.close();
});

test("Disabled profile skips IndexedDB, layout changes preserve local photos", async () => {
  assert.deepEqual(await images.read({}, ["newtab"]), {});
  await images.apply({}, {appearance:{}});
  const {api,config,port} = await device("before");
  await images.apply(api, data);
  await images.copyGallery(api, config[backgroundKey], background("after"));
  config[backgroundKey] = background("after");
  assert.deepEqual(await images.read(api, ["images"]), {images:{...data.images,stored:{before:[png]}}});
  config[backgroundKey] = {id:"remote", key:"background/unsplash"};
  assert.deepEqual(await images.read(api, ["images"]), {images:{stored:{before:[png],after:[png]}}});
  await assert.rejects(images.apply(api, data), /SyncInvalidImages/);
  assert(images.matches({"superNewtab:galleryRevision":{}}, "local"));
  assert(!images.matches({"superNewtab:imageProviders":{}}, "local"));
  port.close();
});

test("Malformed, disguised and oversized images abort without partial writes", async () => {
  const {api,port} = await device("gallery");
  await images.apply(api, data);
  for (const invalid of [null, [], {token:"x"}, {gallery:[]}, {gallery:[png,"not a photo"]},
    {gallery:["data:image/svg+xml;base64,QQ=="]}, {gallery:["data:image/png;base64,PHN2Zz4="]},
    {gallery:["data:image/png;base64,!!"]}, {gallery:Array(257).fill(png)}]) {
    await assert.rejects(images.apply(api, {images:invalid}), /SyncInvalidImages/);
    assert.deepEqual(await images.read(api, ["images"]), data);
  }
  const large = new Blob([new Uint8Array(6 * 1024 * 1024 + 1)], {type:"image/png"});
  await port.write([["gallery", [large]]]);
  await assert.rejects(images.read(api, ["images"]), /SyncInvalidImages/);
  await port.write([["gallery", {provider:"weather"}]]);
  await assert.rejects(images.apply(api, data), /SyncInvalidImages/);
  await assert.rejects(images.read(api, ["images"]), /SyncInvalidImages/);
  port.close();
});

test("inactive galleries transfer by their gallery ID without touching provider cache entries",async()=>{
  const source = await device("active"), receiver = await device("active");
  await images.apply(source.api,{images:{gallery:[png],stored:{inactive:[png]}}});
  await receiver.port.write([["feed",{privateCache:true}]]);
  const snapshot = await images.read(source.api,["images"]);
  await images.apply(receiver.api,snapshot);
  assert.deepEqual(await images.read(receiver.api,["images"]),snapshot);
  assert.deepEqual(new Map(await receiver.port.read()).get("feed"),{privateCache:true});
  receiver.config[backgroundKey] = background("inactive");
  assert.deepEqual((await images.read(receiver.api,["images"])).images.gallery,[png]);
  source.port.close();
  receiver.port.close();
});

test("Encrypted profile installs layout before photos and restores a previous gallery", async () => {
  const {syncSettings, restore} = require("../sync/engine/settings.cjs");
  let file = {exists:false};
  const client = {
    async generateId() {return "settings";},
    async read() {return file;},
    async write(previous, content, name, id, check) {
      await check();
      file = {id, exists:true, content};
    },
  };
  async function install(id) {
    const {api, config, port} = await device(id);
    if (!id) delete config[backgroundKey];
    else config[backgroundKey].display = {};
    api.storage.local = {};
    api.storage.sync.set = async patch => Object.assign(config, patch);
    api.storage.sync.remove = async keys => keys.forEach(key => delete config[key]);
    let state;
    const storage = {
      async load() {return structuredClone(state);},
      async save(_id, value) {state = structuredClone(value);},
    };
    const profile = {type:"google-drive",localRoot:"settings",bookmark_file:"settings.json",
      password:"example-phrase",settingsCategories:["newtab","images"]};
    const options = {id:"test",scope:"gallery",api,client,profile,storage,validate:async()=>{},progress:async()=>{}};
    return {api,config,port,storage,sync:()=>syncSettings(options),restore:id=>restore(options,id,options.scope)};
  }
  const a = await install("first"), b = await install();
  await images.apply(a.api, data);
  await a.sync();
  assert(!file.content.includes(png));
  await b.sync();
  assert.equal(b.config[backgroundKey].id, "first");
  assert.deepEqual(await images.read(b.api, ["images"]), data);
  await images.apply(b.api, {images:{}});
  await b.sync();
  await a.sync();
  assert.deepEqual(await images.read(a.api, ["images"]), {images:{stored:{}}});
  await a.restore((await a.storage.load()).backups.at(-1).id);
  assert.deepEqual(await images.read(a.api, ["images"]), data);
  a.port.close();
  b.port.close();
});

test("New tab wakes the worker after a durable upload or deletion, never with image bytes", async () => {
  const {api,port} = await device("active");
  const notices = [];
  const browser = {storage:{local:{set: async revision => {
    notices.push({revision, snapshot:await images.read(api, ["images"])});
  }}}};
  const globals = {structuredClone, indexedDB:api.indexedDB, browser, Blob, crypto,
    window:{addEventListener(){}, removeEventListener(){}}};
  const cache = new Map();
  const DB = load(require.resolve("../newtab/engine/database.ts"), globals, {}, cache);
  const {indexeddb} = load(require.resolve("../newtab/src/lib/db/storage.ts"), globals, {}, cache);
  const db = DB.init(), session = await indexeddb(db, "tabliss/cache");
  DB.put(db, "weather", {forecast:"cloudy"});
  await session.flush();
  assert.equal(notices.length, 0);
  DB.put(db, "active", [new Blob([Buffer.from(png.split(",")[1], "base64")], {type:"image/png"})]);
  await session.flush();
  DB.put(db, "active", []);
  await session.flush();
  assert.deepEqual(notices.map(event => event.snapshot), [data, {images:{stored:{}}}]);
  const key = "superNewtab:galleryRevision";
  for (const {revision} of notices) {
    assert.deepEqual(Object.keys(revision), [key]);
    assert.match(revision[key], /^[0-9a-f-]{36}$/);
    assert(images.matches(revision,"local"));
  }
  assert.notEqual(notices[0].revision[key], notices[1].revision[key]);
  session.dispose();
  port.close();
});
