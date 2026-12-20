const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const load = require("./helpers/load-ts.cjs");

test("legacy session entries remain readable, and per-key writes recover in order", async () => {
  const old = {time:1,value:["old"]};
  const local = {}, session = {"superVpn:last-choices":old};
  let rejectNext = true;
  const { storage } = load("vpn/runtime/tools/storage.ts", {chrome:{storage:{session}}}, {
    "./nativeStorage":{nativeStorage:{
      get:async area=>area==="session"?session:local,
      set:async (_,values)=>{
        if(rejectNext) {rejectNext=false; throw Error("write failed")}
        Object.assign(local,values);
      },
      remove:async (area,name)=>delete (area==="session"?session:local)[name]
    }}
  });
  const key = storage.item("last-choices");
  assert.deepEqual(await key.get(),old);
  const failed = assert.rejects(key.setValue(["bad"]),/write failed/);
  await Promise.all([failed,key.transactionValue(list=>[...list,"a"],[]),
    storage.item("last-choices").transactionValue(list=>[...list,"b"],[])]);
  assert.deepEqual((await key.get()).value,["old","a","b"]);
  await key.remove();
  assert.equal(await key.get(),undefined);
});

test("binary status cache shares downloads, accepts previous records and replaces corruption", async t => {
  const data = new Uint8Array(4 + 6 * 10000);
  data[0] = 1;
  for (let offset = 4; offset < data.length; offset += 6)
    data.set([7, 42, 0, 0, 0, 63], offset);
  let saved, downloads = 0, writes = 0;
  const {getLoads} = load("vpn/runtime/vpn/getLoads.ts", {atob, btoa}, {
    "../tools/storage": {storage: {
      getItem: async () => saved,
      setItem: async (_, value) => { saved = value; writes++; },
    }},
    "../account/fetchWithUserInfo": {fetchWithUserInfo: async () => { downloads++; return data.buffer; }},
    "./getLoadsMaxAge": {getLoadsMaxAge: async () => 300000},
  });
  const [first, second] = await Promise.all([getLoads("a"), getLoads("a")]);
  assert.equal(first, second);
  assert.equal(first.loads.length, 10000);
  assert.equal(writes, 1);
  const before = JSON.stringify({time:first.time, value:first.loads}).length;
  const after = JSON.stringify(saved).length;
  t.diagnostic(`10k status records: ${before} -> ${after} bytes`);
  assert.ok(after < before / 10);
  assert.deepEqual(await getLoads("a"), first);
  saved = {time:first.time, value:first.loads};
  assert.deepEqual(await getLoads("a"), first);
  assert.equal(downloads, 1);
  saved = {time:first.time, binary:"!"};
  assert.equal((await getLoads("a")).loads.length, 10000);
  assert.equal(downloads, 2);
});

test("malformed status tables cannot be applied as a partial update", () => {
  const {extractLoadsAndStatuses:decode} = load("vpn/runtime/vpn/extractLoadsAndStatuses.ts");
  const bytes = Uint8Array.from([1,0,0,0,7,42,0,0,0,63]);
  const [status] = decode(bytes.buffer);
  assert.equal(status.ServerCapacity,0.5);
  assert.equal(status.Load,42);
  assert.ok(status.Enabled && status.Visible && status.AutoConnectable);
  for (const corrupt of [bytes.slice(0,9), Uint8Array.from([...bytes,4]), Uint8Array.from([2,...bytes.slice(1)])])
    assert.equal(decode(corrupt.buffer).length,0);
});

test("worker locale resolves regional preferences and never builds URLs from unchecked values", async () => {
  for (const [language, expected] of [
    ["pt-PT", "pt_PT"], ["pt-AO", "pt_BR"], ["es-419", "es_LA"],
    ["zh-Hant-TW", "zh_TW"], ["fil", "fil_PH"], ["no", "nb_NO"], ["../../invalid", "en_US"],
  ]) {
    const calls = [];
    const catalog = load("vpn/runtime/tools/translate.ts", {
      navigator: {language}, fetch: async path => {
        calls.push(path);
        return {ok: true, json: async () => ({connected: "VPN {0}"})};
      }
    }, {"./getRuntime": {getRuntime: () => undefined}});
    await catalog.fetchTranslations();
    assert.deepEqual(calls, expected === "en_US" ? [] : ["/vpn/locales/" + expected + ".json"]);
    if (calls.length) assert.equal(catalog.vpnText("connected", "A$&{0}"), "VPN A$&{0}");
  }
});

test("old locale requests cannot replace a newer catalog and failures use English", async () => {
  let locale = "pt_BR", release;
  const late = new Promise(resolve => {release = resolve});
  const catalog = load("vpn/runtime/tools/translate.ts", {
    fetch: async path => {
      if(path.includes("pt_BR")) await late;
      return {ok: locale !== "ca_ES", json: async () => ({connected:path + " {0}"})};
    }
  }, {"./locale": {getLocale: () => locale}});
  const first = catalog.fetchTranslations();
  locale = "de_DE";
  await catalog.fetchTranslations();
  release();
  await first;
  assert.match(catalog.vpnText("connected", "A"), /de_DE/);
  locale = "ca_ES";
  await catalog.fetchTranslations();
  assert.match(catalog.vpnText("connected", "A"), /Connected.*A/);
});

test("each of the 35 worker translations keeps the complete contract and placeholder counts", () => {
  const files = fs.readdirSync("vpn/locales");
  assert.equal(files.length,35);
  const {english} = load("vpn/runtime/tools/translate.ts", {}, {"./locale":{}});
  const slots = text => text.match(/\{\d+\}/g)?.sort() || [];
  for(const file of files) {
    const data = JSON.parse(fs.readFileSync("vpn/locales/"+file,"utf8"));
    assert.deepEqual(Object.keys(data).sort(), Object.keys(english).sort(),file);
    for(const [key, source] of Object.entries(english)) {
      assert.ok(data[key].trim(), file + key);
      assert.deepEqual(slots(data[key]), slots(source), file + key);
    }
  }
});

test("all VPN policy keys bind to the existing local records and share one handle",()=>{
  const calls=[];
  const {featureEntry}=load("vpn/runtime/vpn/feature-storage.ts",{},{
    "../tools/storage":{storage:{item:key=>{calls.push(key);return {key};}}}
  });
  for(const key of ["auto-connect","secure-core","notification","split-tunneling","prevent-webrtc-leak"]){
    const entry=featureEntry(key);
    assert.equal(entry.key,key==="notification"?"notifications-enabled":key);
    assert.equal(entry,featureEntry(key));
  }
  assert.equal(calls.length,5);
});

test("authorization relay is installed once per document and can restart after disabling",()=>{
  const handlers={},target={location:{origin:"https://account.proton.me"},addEventListener:(type,fn)=>handlers[type]=fn};
  let count=0;
  const bind=()=>load("vpn/runtime/transmit.ts",{window:target},{
    "./tools/getRuntime":{getRuntime:()=>({})},
    "./tools/relayMessagesToExtension":{relayMessagesToExtension:()=>count++}
  });
  bind();bind();
  assert.equal(count,1);
  handlers["super-extension:vpn-disabled"]();
  bind();assert.equal(count,2);
  target.location.origin="https://invalid.example";
  handlers["super-extension:vpn-disabled"]();
  bind();assert.equal(count,2);
});
