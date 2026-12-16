const {test} = require("node:test");
const assert = require("node:assert/strict");
const {defaultCategories, selectCategories, validSettingsFile} = require("../sync/settings-profile.cjs");
const {profileStore, normalize} = require("../sync/engine/profiles.cjs");
const {profileScope} = require("../sync/engine/runner.cjs");
const {serialize, readFile, prepareImport, importBatch} = require("../sync/source/backups.cjs");

const drive = {type:"google-drive", localRoot:"settings", password:"a valid test passphrase", refreshToken:"local-token"};
const git = {type:"git", localRoot:"settings", passphrase:"a valid test passphrase", password:"git-token", url:"https://example.test/profiles"};
function localStore() {
  const state = {};
  return profileStore({
    get:async key=>({[key]:state[key]}),
    set:async changes=>Object.assign(state,changes),
  });
}

test("settings profiles select only recognised categories and fail closed on malformed input", async () => {
  assert.deepEqual(selectCategories(),["appearance","modules","cleanup","autoplay","tabs","newtab","map","spotify","reader","reading"]);
  const store = localStore();
  const id = await store.create(git);
  assert.equal((await store.read())[id].bookmark_file,"settings.json");
  assert.deepEqual((await store.read())[id].settingsCategories,defaultCategories);
  for (const settingsCategories of [null, [], ["unknown"], ["reader","reader"], "all", ["vpn",{}]]) {
    await assert.rejects(store.patch(id,{settingsCategories}),/UiInvalidConfig/);
  }
  await assert.rejects(store.create({...git,passphrase:""}),/UiInvalidConfig/);
  await assert.rejects(store.create({...drive,password:"short"}),/UiInvalidConfig/);
  await assert.rejects(store.patch(id,{passphrase:""}),/UiInvalidConfig/);
  assert.deepEqual((await store.read())[id].settingsCategories,defaultCategories);
  await store.patch(id,{settingsCategories:["images","tabs","vpn"]});
  assert.deepEqual((await store.read())[id].settingsCategories,["tabs","vpn","images"]);
  assert.equal(validSettingsFile("sync/settings.json","git"),true);
  assert.equal(validSettingsFile("sync/settings.json","google-drive"),false);
  for (const path of ["bookmarks.xbel","../a.json","a/.git/b.json","/a.json","\\a.json","x//a.json","a\0.json"]) {
    await assert.rejects(store.patch(id,{bookmark_file:path}),/UiInvalidConfig/);
  }
});

test("settings consent is local and invalidated when the destination changes", async () => {
  for (const provider of [drive,git]) {
    const store=localStore();
    const id=await store.create({...provider,settingsConsent:true});
    await store.patch(id,{syncing:0.5});
    assert.equal((await store.read())[id].settingsConsent,true);
    await store.patch(id,{bookmark_file:"second.json",settingsConsent:true});
    assert.equal((await store.read())[id].settingsConsent,false);
    await store.patch(id,{settingsConsent:true});
    await store.patch(id,{settingsCategories:["vpn"],settingsConsent:true});
    assert.equal((await store.read())[id].settingsConsent,false);
    await store.patch(id,{localRoot:"tabs",bookmark_file:"tabs.xbel"});
    assert.equal((await store.read())[id].settingsConsent,undefined);
  }
});

test("profile backup on another device keeps category choices but requires its own permission and credentials", async () => {
  const source=[drive,git].map(profile=>normalize({...profile,settingsConsent:true,enabled:true,settingsCategories:["reader","vpn"]}));
  const bytes = await serialize(source);
  assert.doesNotMatch(Buffer.from(bytes).toString(),/passphrase|git-token|local-token|settingsConsent/);
  const restored = await readFile(new Blob([bytes]));
  const device = localStore();
  const imported = await importBatch(restored.map(item=>({...item,settingsConsent:true})),
    async data=>({id:await device.create(data)}),async()=>{});
  assert.equal(imported.retry,null);
  for (const id of imported.ids) {
    const data=(await device.read())[id];
    assert.equal(data.localRoot,"settings");
    assert.deepEqual(data.settingsCategories,["reader","vpn"]);
    assert.equal(data.settingsConsent,false);
    assert.equal(data.enabled,false);
    await assert.rejects(device.patch(id,{enabled:true}),/UiInvalidConfig/);
    const key=data.type==="git"?"passphrase":"password";
    await device.patch(id,{[key]:"replacement passphrase",enabled:true});
  }
  const unlock=await readFile(new Blob([await serialize(source,"backup passphrase")]));
  const protectedProfiles=prepareImport(await unlock("backup passphrase"));
  assert.equal(protectedProfiles[1].passphrase,git.passphrase);
  assert.equal(protectedProfiles[0].password,drive.password);
  assert.equal(protectedProfiles[0].settingsConsent,undefined);
  let created=0;
  await assert.rejects(importBatch([source[0],{...source[1],settingsCategories:["privateKeys"]}],()=>created++,()=>{}),/InvalidBackup/);
  assert.equal(created,0);
});

test("settings documents keep a stable scope distinct from bookmarks", () => {
  const oauth={googleClientId:"client"};
  for (const profile of [normalize(drive),normalize(git)]) {
    const scope = profileScope(profile,oauth);
    assert.deepEqual(profileScope({...profile,settingsCategories:["vpn"]},oauth),scope);
    assert.notDeepEqual(profileScope({...profile,bookmark_file:"second.json"},oauth),scope);
    assert.notDeepEqual(profileScope({...profile,localRoot:"tabs"},oauth),scope);
  }
});
