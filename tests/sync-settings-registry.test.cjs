"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../sync/engine/settings-registry.cjs");
const {merge} = require("../sync/engine/settings-merge.cjs");

function device(local = {}, sync = {}) {
  const reads = [];
  const area = values => ({
    async get(keys) {
      reads.push(...keys);
      return structuredClone(Object.fromEntries(keys.filter(k => Object.hasOwn(values,k)).map(k=>[k,values[k]])));
    },
    async set(patch) { Object.assign(values,structuredClone(patch)); },
    async remove(keys) { for (const key of keys) delete values[key]; }
  });
  return {storage:{local:area(local),sync:area(sync)}, local, sync, reads};
}

const categories = ["appearance","modules","cleanup","autoplay","tabs","vpn"];
test("history sync transfers filters and age only, merging independent site additions",async()=>{
  const saved = {historyDays:7,historyCleanupMode:"include",includedHistorySites:["a.test"],excludedHistorySites:["keep.test"]};
  const snapshot = await registry.read(device(saved),["cleanup"]);
  assert.deepEqual(snapshot.cleanup,saved);
  const merged = merge({},snapshot,{cleanup:{includedHistorySites:["b.test"]}},["cleanup"]);
  const target = device();
  await registry.apply(target,merged);
  assert.deepEqual(target.local.includedHistorySites,["a.test","b.test"]);
  assert.equal(target.local.historyDays,7);
  assert.throws(()=>registry.validate({cleanup:{historyDays:2}}));
});
test("history sync accepts 14 and 28 days and upgrades the legacy month",async()=>{
  for (const historyDays of [14,28,30]) {
    const target = device();
    const expected = historyDays === 30 ? 28 : historyDays;
    await registry.apply(target,{cleanup:{historyDays}});
    assert.equal(target.local.historyDays,expected);
    assert.equal((await registry.read(device({historyDays}),["cleanup"])).cleanup.historyDays,expected);
  }
});
const locale = "tabliss/config/locale";
const vpnSplit = "superVpn:split-tunneling";
const secrets = {
  "superVpn:session": {uid:"private",accessToken:"secret"},
  "superVpn:credentials": {Password:"private"},
  "superVpn:connectedServer": {server:"private"},
  "superVpn:config": {policy:"private"}, "superVpn:loginFlow":"secret",
  "superModules:sync":false, "superSync:accounts":"private",
  popupView:"private", paused:true, pauseUntil:123, lastClearTime:42, activeCleanupReport:"private"
};

test("two clean profiles converge without exporting runtime data or credentials", async () => {
  const a = device({
    ...secrets, theme:"light", popupHeight:510, "superModules:tabs":false, "superModules:cleanup":false, "superModules:vpn":false,
    clearHistory:false, clearCookies:true, cookieCleanupMode:"include", includedSites:["xn--bcher-kva.example"],
    excludedCacheSites:["localhost:443"], excludedLocalStorageSites:["[::1]:1234"], cleanupNotifications:false,
    autoplay:{enabled:true,globalBehavior:"allow",siteSettings:{"video.example":"block"}},
    tabGuard:{enabled:true,scope:"first",singleNewTab:true,newTabLast:true},
    "superVpn:notifications-enabled":{value:false,metadata:"private"},
    "superVpn:reconnect-fastest":{value:true}, "superVpn:auto-connect":{value:false},
    [vpnSplit]:{enabled:true,mode:"exclude",blockDirectOnFailure:true,
      value:[{mode:"exclude",domain:"office.example",withSubDomains:true}]}
  },{[locale]:"en"});
  const b = device({theme:"dark",clearCookies:false,excludedSites:[],pendingClear:true,paused:false,
    "superVpn:session":{uid:"deviceB"}},{[locale]:"pt-BR"});
  const payload = await registry.read(a,categories);
  assert.ok(a.reads.every(k=>!Object.hasOwn(secrets,k)));
  assert.doesNotMatch(JSON.stringify(payload),/secret|private/);
  const fresh = await registry.read(b,categories);
  assert.ok(Object.values(fresh).every(value=>Object.keys(value).length===0));
  await registry.apply(b,merge({},fresh,payload,categories));
  assert.deepEqual(await registry.read(b,categories),payload);
  assert.equal(b.local.pendingClear,false);
  assert.equal(b.local.paused,false);
  assert.equal(b.local["superVpn:session"].uid,"deviceB");
  assert.equal(b.local["superModules:vpn"],false);
  assert.deepEqual(b.local[vpnSplit],a.local[vpnSplit]);
  assert.equal(b.sync[locale],"en");
  assert.equal(b.local.autoplay.globalBehavior,"allow");
  assert.equal(b.local.tabGuard.scope,"first");
  await registry.apply(b,fresh);
  assert.deepEqual(await registry.read(b,categories),fresh);
  assert.equal(b.local.theme,"dark");
  assert.equal(b.sync[locale],"pt-BR");
  assert.equal(b.local.clearHistory,true);
  assert.deepEqual(b.local.includedSites,[]);
});

test("merges concurrent list changes and propagates resets without touching unrelated preferences", async () => {
  const a = device({excludedSites:["a.example"],clearHistory:false,theme:"light"});
  const b = device({excludedSites:["b.example"],theme:"system"});
  const keys = ["cleanup"];
  const result = merge({},await registry.read(a,keys),await registry.read(b,keys),keys);
  await registry.apply(a,result);
  await registry.apply(b,result);
  assert.deepEqual(b.local.excludedSites,["a.example","b.example"]);
  assert.equal(b.local.clearHistory,false);
  assert.equal(b.local.theme,"system");
  a.local.clearHistory = true;
  a.local.excludedSites = [];
  b.local.excludedSites.push("c.example");
  const next = merge(result,await registry.read(a,keys),await registry.read(b,keys),keys);
  await registry.apply(b,next);
  assert.deepEqual(b.local.excludedSites,["c.example"]);
  assert.equal(b.local.clearHistory,true);
  assert.deepEqual(await registry.read(b,keys),next);
});

test("validation rejects malformed fields, untrusted hosts, unauthorized keys before storage writes", async () => {
  for (const invalid of [
    {cleanup:{paused:true}}, {cleanup:{cookieCleanupMode:"any"}}, {cleanup:{enabled:"true"}},
    {cleanup:{excludedSites:["https://user:pass@example.org"]}}, {cleanup:{excludedSites:["example.org/?token"]}},
    {appearance:{toolbarView:"tab"}}, {cleanup:{"cleanupWatch:excludedSites":{route:[],recursive:true}}},
    {appearance:{popupHeight:601}}, {appearance:{theme:"pink"}}, {appearance:{locale:"other"}},
    {autoplay:{siteSettings:{"a.example:80":"allow"}}}, {autoplay:{siteSettings:{"a.example":"play"}}},
    {autoplay:{siteSettings:JSON.parse('{"__proto__":"allow"}')}}, {tabs:{scope:"all"}},
    {modules:{vpn:"false"}}, {modules:{sync:false}}, {modules:{cleanup:0}},
    {vpn:{session:{}}}, {vpn:{"reconnect-fastest": {value:true}}}, {vpn:{"split-tunneling":{value:[],token:"x"}}},
    {vpn:{"split-tunneling":{value:[{domain:"example.org",withSubDomains:true,password:"x"}]}}}
  ]) {
    const api = device();
    await assert.rejects(registry.apply(api,{appearance:{theme:"light"},...invalid}), {code:"SyncInvalidFile"});
    assert.deepEqual(api.local,{});
    assert.deepEqual(api.sync,{});
  }
});

test("only portable changes can schedule settings synchronization", () => {
  for (const key of Object.keys(secrets)) assert.equal(registry.matches({[key]:{}},"local"),false);
  for (const key of ["theme","toolbarView","tabGuard","cleanupNotifications","superModules:tabs","superModules:vpn",vpnSplit]) {
    assert.equal(registry.matches({[key]:{}},"local"),true);
    assert.equal(registry.matches({[key]:{}},"session"),false);
  }
  assert.equal(registry.matches({[locale]:{}},"sync"),true);
  assert.equal(registry.matches({[locale]:{}},"local"),false);
});

test("VPN choices travel without changing whether the receiving browser is connected",async()=>{
  const selected="superVpn:last-choice", history="superVpn:last-choices";
  const a=device({[selected]:{time:42,value:{connected:true,exitCountry:"CH"}},
    [history]:{time:42,value:[{time:42,value:{connected:true,exitCountry:"CH"}}]}});
  const b=device({[selected]:{time:12,value:{connected:false,exitCountry:"US"}}});
  const snapshot=await registry.read(a,["vpn"]);
  assert.deepEqual(snapshot,{vpn:{"last-choice":{exitCountry:"CH"},"last-choices":[{exitCountry:"CH"}]}});
  await registry.apply(b,snapshot);
  assert.deepEqual(b.local[selected].value,{connected:false,exitCountry:"CH"});
  assert.deepEqual(await registry.read(b,["vpn"]),snapshot);
});

test("mirror policy travels with the folder and cannot be combined with another route",async()=>{
  const key="cleanupWatch:excludedHistorySites",api=device();
  const original = {route:["title:A"],recursive:true};
  const snapshot = value=>({cleanup:{[key]:value}});
  const mirror = {...original,mirror:true};
  api.bookmarks = {getTree:async()=>[{id:"0",children:[{id:"local",title:"A",children:[{url:"https://private.test"}]}]}]};
  await registry.apply(api,snapshot(original));
  await registry.apply(api,snapshot(mirror));
  assert.deepEqual(await registry.read(api,["cleanup"]),snapshot(mirror));
  assert.equal(api.local[key].id,"local");
  assert.ok(registry.matches({[key]:{oldValue:original,newValue:mirror}},"local"));
  assert.throws(()=>registry.validate(snapshot({...original,mirror:"false"})));
  assert.throws(()=>merge(snapshot(original),snapshot(mirror),snapshot({...original,route:["title:B"]}),["cleanup"]),
    {code:"SyncSettingsConflict"});
});
test("watch names are disambiguated and new scans don't schedule another sync",async()=>{
  const key="cleanupWatch:includedCacheSites", api=device();
  const selection = {route:["title:A / B"],recursive:false};
  api.bookmarks={getTree:async()=>[{id:"0",children:[{id:"1",title:"A / B"},{id:"2",title:"A / B"}]}]};
  await registry.apply(api,{cleanup:{[key]:selection}});
  assert.equal(api.local[key].id,null);
  assert.equal(api.local[key].missing,true);
  assert.deepEqual((await registry.read(api,["cleanup"])).cleanup[key],selection);
  const changed = (oldValue,newValue) => registry.matches({[key]:{oldValue,newValue}},"local");
  assert.ok(changed(null,selection));
  assert.ok(changed(selection,null));
  assert.ok(!changed(selection,{...selection,seen:["domain.test"]}));
});

test("an imported VPN policy cannot exceed DNR capacity or modify any other settings on failure",async()=>{
 const value=Array.from({length:500},(_,i)=>({domain:"x".repeat(40)+i+".test",mode:"include",withSubDomains:true}));
 for (const sites of [value,value.slice(0,1)]) {
  const api=device();
  api.declarativeNetRequest={getDynamicRules:async()=>[],isRegexSupported:async()=>({isSupported:false})};
  await assert.rejects(registry.apply(api,{appearance:{theme:"light"},vpn:{"split-tunneling":{
   mode:"include",blockDirectOnFailure:false,value:sites,
  }}}),{code:"SyncInvalidFile"});
  assert.deepEqual(api.local,{});
  assert.deepEqual(api.sync,{});
 }
});
