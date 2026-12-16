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
