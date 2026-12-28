const { test } = require("node:test");
const assert = require("node:assert/strict");
const { merge, equal } = require("../sync/engine/settings-merge.cjs");

test("settings equality ignores key order, preserves array order and distinguishes reset, null and false", () => {
  assert.equal(equal({a: {b:[true, null], c:2}}, {a:{c:2, b:[true, null]}}), true);
  assert.equal(equal([1,2], [2,1]), false);
  assert.equal(equal([1], {0:1}), false);
  assert.equal(equal({a:null}, {}), false);
  assert.equal(equal({a:false}, {a:null}), false);
});

test("first settings sync combines sparse categories and nested fields, preserving unchecked remote data", () => {
  const a = {appearance:{theme:"light"}, autoplay:{siteSettings:{"a.test":"allow"}}, vpn:{enabled:true}};
  const b = {appearance:{popupHeight:520}, autoplay:{siteSettings:{"b.test":"block"}}, vpn:{enabled:false}};
  const result = merge({}, a, b, ["appearance", "autoplay"]);
  assert.deepEqual(result, {appearance:{theme:"light",popupHeight:520},
    autoplay:{siteSettings:{"a.test":"allow","b.test":"block"}}, vpn:{enabled:false}});
  result.vpn.enabled = true;
  result.appearance.theme = "system";
  assert.equal(b.vpn.enabled, false);
  assert.equal(a.appearance.theme, "light");
  assert.deepEqual(merge({}, {}, b, ["appearance"]), b);
});

test("two devices converge after independent edits, resets and deletions", () => {
  const base = {map:{speed:1, blur:15}, tabs:{enabled:true, singleNewTab:false}, reader:{font:16}};
  const a = {map:{speed:2, blur:15}, tabs:{singleNewTab:false}, reader:{font:18}};
  const b = {map:{speed:1, blur:9}, tabs:{enabled:true, singleNewTab:true}, reader:{font:18}};
  const expected = {map:{speed:2, blur:9}, tabs:{singleNewTab:true}, reader:{font:18}};
  const selected = Object.keys(base);
  assert.deepEqual(merge(base, a, b, selected), expected);
  assert.deepEqual(merge(base, b, a, selected), expected);
  assert.deepEqual(merge(base, a, expected, selected), expected);
  assert.deepEqual(merge(expected, expected, expected, selected), expected);
});

test("unordered exception and reading lists combine additions and deletions without duplicates", () => {
  for (const [category, field] of [
    ["cleanup","includedCacheSites"], ["cleanup","excludedSites"],
    ["cleanup","excludedLocalStorageSites"], ["reading","owner/repo:stars"]
  ]) {
    const snapshot = list => ({[category]:list ? {[field]:list} : {}});
    const run = (base, local, remote) =>
      merge(snapshot(base), snapshot(local), snapshot(remote), [category]);
    assert.deepEqual(run(undefined, ["b","b"], ["a"]), snapshot(["a","b"]));
    assert.deepEqual(run(["a","b","c"], ["b","c","d"], ["a","c","e"]), snapshot(["c","d","e"]));
    assert.deepEqual(run(["a"], undefined, ["b","a"]), snapshot(["b"]));
    assert.deepEqual(run(["a"], ["a"], undefined), snapshot());
    if (category === "cleanup") assert.deepEqual(run(["a","b"], ["a"], ["b"]), snapshot());
  }
});

test("incompatible concurrent edits, deletion versus edit, or conflicting first sync abort without exposing values", () => {
  for (const [before, local, remote] of [
    [{speed:1}, {speed:2}, {speed:3}],
    [undefined, {speed:2}, {speed:3}],
    [{speed:1}, {}, {speed:3}],
    [{position:{line:1}}, {}, {position:{line:2}}],
    [{widgets:[1,2]}, {widgets:[2,1]}, {widgets:[1,3]}]
  ]) {
    assert.throws(() => merge({map:before}, {map:local}, {map:remote}, ["map"]),
      {code:"SyncSettingsConflict", message:"SyncSettingsConflict"});
  }
});

test("recent histories converge, respect removals and retain their respective ordering and limits", () => {
  const snapshot = (recent,ids) => ({reading:{recent},vpn:{"last-choices":ids.map(logicalId=>({logicalId}))}});
  const keys = ["reading","vpn"];
  const base = snapshot(["old","gone"],[0,1]);
  const left = snapshot(["a","old"],[1,2]);
  const right = snapshot(["b","old","gone"],[0,1,3]);
  const expected = snapshot(["a","b","old"],[1,3,2]);
  assert.deepEqual(merge(base,left,right,keys),expected);
  assert.deepEqual(merge(base,right,left,keys),expected);
  assert.deepEqual(merge(base,left,expected,keys),expected);
  assert.deepEqual(merge({},snapshot(["a","c","e","g","i"],[1,3,5]),
    snapshot(["b","d","f","h","j"],[2,4,6]),keys),
    snapshot(["a","b","c","d","e","f","g","h"],[1,4,3,6,5]));
});

test("reading compares text locations across layouts and never splices two positions", () => {
  const snapshot = position => ({reading:{"owner/repo:position:chapter":position}});
  const run = (base,left,right) => merge(snapshot(base),snapshot(left),snapshot(right),["reading"]);
  const base = {block:3,anchor:81,character:10,offset:90,inset:0};
  const layout = {...base,offset:110,inset:-2};
  const next = {...base,character:20,offset:134};
  assert.deepEqual(run(base,layout,base),snapshot(base));
  assert.deepEqual(run(base,layout,next),snapshot(next));
  assert.deepEqual(run(base,next,layout),snapshot(next));
  assert.deepEqual(run(base,{...base,edge:"end"},{...layout,edge:"end"}),snapshot({...layout,edge:"end"}));
  const further = {...base,block:4,anchor:92,character:0};
  assert.deepEqual(run(base,next,further),snapshot(further));
  assert.deepEqual(run(base,further,next),snapshot(further));
  assert.deepEqual(run(base,next,{...base,character:15}),snapshot(next));
  assert.deepEqual(run(base,{...base,edge:"end"},further),snapshot({...base,edge:"end"}));
  assert.deepEqual(run(further,further,base),snapshot(base));
  assert.deepEqual(run(further,base,further),snapshot(base));
  const legacy = {block:3,anchor:81,offset:90};
  assert.deepEqual(run(legacy,{...legacy,offset:91},{...legacy,offset:92}),snapshot({...legacy,offset:92}));
});

test("reading resolves only concurrent resume pointers and preserves both chapter positions", () => {
  const last = "owner/book:last";
  const left = {[last]:"a.md","owner/book:position:a.md":{block:3,anchor:7,offset:1}};
  const right = {[last]:"b.md","owner/book:position:b.md":{block:4,anchor:8,offset:0}};
  const run = (base,direction) => merge({reading:base},{reading:left},{reading:right},["reading"],direction).reading;
  assert.deepEqual(run({}),{...left,...right});
  assert.deepEqual(run({[last]:"intro.md"}),{...left,...right});
  assert.equal(run({[last]:"b.md"})[last],"a.md");
  assert.deepEqual(run({},"push"),left);
  assert.deepEqual(run({},"pull"),right);
  assert.throws(()=>run({...left,[last]:"intro.md","owner/book:position:a.md":{block:1,anchor:0,offset:0}}),
    {code:"SyncSettingsConflict"});
});

test("reading conflicts expose only fixed labels, never a repository or value", () => {
  const snapshot = value => ({reading:{"private/repo:repository":{name:value,favorite:false,restricted:true}}});
  assert.throws(()=>merge({},snapshot("left"),snapshot("right"),["reading"]),error=>{
    assert.deepEqual({...error},{code:"SyncSettingsConflict",category:"reading",readingReason:"name"});
    return true;
  });
});

test("todo matches IDs, retains batch order and rejects ambiguous changes", () => {
  const task = id => ({id,contents:"same text",completed:false});
  const [a,b,c,d,e] = ["a","b","c","d","e"].map(task);
  const snapshot = items => ({newtab:{"data/list":{items}}});
  const run = (base,left,right) => merge(snapshot(base),snapshot(left),snapshot(right),["newtab"]).newtab["data/list"].items;
  const left = [{...a,completed:true},e,c];
  const right = [{...a,contents:"edited"},b,d];
  const expected = [{...a,contents:"edited",completed:true},d,e,c];
  assert.deepEqual(run([a,b],left,right),expected);
  assert.deepEqual(run([a,b],right,left),expected);
  assert.deepEqual(run([a,b],left,expected),expected);
  assert.deepEqual(run([a,b],[a],[b]),[]);
  for (const [base,l,r] of [
    [[a],[],[{...a,completed:true}]],
    [[a],[{...a,contents:"one"}],[{...a,contents:"two"}]],
    [[a,b],[b,a],[a,b,c]],
    [[],[a,a],[b]],
    [[],[a],[{...a,contents:"collision"}]]
  ]) assert.throws(()=>run(base,l,r),{code:"SyncSettingsConflict",category:"newtab",detail:"tasks"});
});

test("working days merge as a set, ordered notes and links still require a decision", () => {
  const snapshot = data => ({newtab:{"data/widget":data}});
  const run = (base,left,right) => merge(snapshot(base),snapshot(left),snapshot(right),["newtab"]);
  assert.deepEqual(run({days:[1,2]},{days:[1,3]},{days:[2,4]}),snapshot({days:[3,4]}));
  assert.deepEqual(run({days:[1,2]},{days:[1]},{days:[2]}),snapshot({days:[]}));
  for (const field of ["notes","links","messages"]) {
    assert.throws(()=>run({[field]:[]},{[field]:["one"]},{[field]:["two"]}),
      {code:"SyncSettingsConflict",detail:field});
  }
});

test("VPN selection never combines different connection targets or replaces a unilateral edit", () => {
  const snapshot = value => ({vpn:{"last-choice":value}});
  const left = snapshot({logicalId:42}), right = snapshot({pick:"random"});
  assert.throws(()=>merge({},left,right,["vpn"]),{code:"SyncSettingsConflict",detail:"server"});
  assert.deepEqual(merge(left,left,right,["vpn"]),right);
  assert.deepEqual(merge(right,left,right,["vpn"]),left);
  assert.deepEqual(merge({},left,right,["vpn"],"pull"),right);
});

test("explicit settings directions affect selected categories only", () => {
  const a = {appearance:{theme:"light"}, map:{speed:2}};
  const b = {appearance:{theme:"system"}, map:{speed:3}};
  assert.deepEqual(merge({}, a, b, ["appearance"], "push"), {appearance:a.appearance, map:b.map});
  assert.deepEqual(merge({}, a, b, ["appearance"], "pull"), b);
  assert.deepEqual(merge({}, a, b, [], "sync"), b);
  assert.throws(() => merge({}, a, b, ["map"], "unexpected"), {code:"SyncUnsupportedStrategy"});
});

test("nested user keys are treated as data, never inherited properties", () => {
  const a = {autoplay:{siteSettings:JSON.parse('{"__proto__":"allow","constructor":"block"}')}};
  const b = {autoplay:{siteSettings:{toString:"allow"}}};
  const result = merge({}, a, b, ["autoplay"]);
  assert.deepEqual(result.autoplay.siteSettings, {...a.autoplay.siteSettings, ...b.autoplay.siteSettings});
});
