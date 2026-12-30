const { test } = require("node:test");
const assert = require("node:assert/strict");
const { serialize, readFile, prepareImport, importBatch } = require("../sync/source/backups.cjs");

const password = "file-password-marker";
const git = {
  type: "git", url: "https://marker-user:marker-password@example.test/a.git?auth=marker-query#marker-hash",
  username: "marker-login", password: "marker-git", passphrase: "marker-key", filePassphrase: "marker-file-key",
  label: "Example", branch: "main", localRoot: "123", bookmark_file: "test.xbel",
  headers: { Authorization: "marker-header" }, privateKey: "marker-private",
  accessToken: "marker-session", bookmarks: [{ title: "marker-tree" }], history: ["marker-history"],
};
const drive = {
  type: "google-drive", bookmark_file: "cloud.xbel", password: "marker-drive",
  localRoot: "tabs", refreshToken: "marker-refresh", clientSecret: "marker-oauth",
  enabled: true, syncIntervalEnabled: true, syncOnStartupEnabled: true,
};
const profiles = [git, drive];
const asFile = data => new Blob([JSON.stringify(data)]);

test("safe export projects nested and historical data without mutating originals", async () => {
  const before = structuredClone(profiles);
  const bytes = await serialize(profiles);
  assert.doesNotMatch(Buffer.from(bytes).toString(), /marker/);
  const restored = prepareImport(await readFile(new Blob([bytes])));
  assert.equal(restored[0].url, "https://example.test/a.git");
  assert.equal(restored[0].localRoot, null);
  assert.equal(restored[0].password, "");
  assert.equal(restored[0].filePassphrase, undefined);
  assert.equal(restored[1].localRoot, "tabs");
  assert.equal(restored[1].syncOnStartupEnabled, false);
  assert.deepEqual(profiles, before);
  for (const type of ["s3","webdav","dropbox","nextcloud-folders","nextcloud-bookmarks","linkwarden","karakeep"]) {
    const old = { ...git, type, label: git.url };
    for (const key of [null, password]) {
      const value = await readFile(new Blob([await serialize([old], key)]));
      const list = key ? await value(key) : value;
      assert.doesNotMatch(JSON.stringify(list), /marker/);
      assert.throws(() => prepareImport(list), /SyncProviderDisabled/);
    }
  }
});

test("legacy and protected files keep only portable credentials and authenticate before import", async () => {
  const legacy = prepareImport(await readFile(asFile(profiles)));
  assert.equal(legacy[0].password, git.password);
  assert.equal(legacy[0].filePassphrase, git.filePassphrase);
  assert.equal(legacy[1].password, drive.password);
  assert.equal(legacy[1].refreshToken, undefined);
  assert.equal(legacy[0].headers, undefined);
  const first = await serialize(profiles, password);
  const second = await serialize(profiles, password);
  assert.notDeepEqual(first, second);
  assert.doesNotMatch(Buffer.from(first).toString(), /marker/);
  const unlock = await readFile(new Blob([first]));
  await assert.rejects(unlock("wrong-password"));
  const decrypted = await unlock(password);
  assert.doesNotMatch(JSON.stringify(decrypted), /marker-(refresh|session|oauth|private|header|user|query|hash|password|tree|history)/);
  assert.deepEqual(prepareImport(decrypted), legacy);
  const envelope = JSON.parse(Buffer.from(first));
  for (const change of [{version:2},{iterations:1e9},{salt:"AA=="},{iv:""},{extra:true}])
    await assert.rejects(readFile(asFile({...envelope,...change})));
  const altered = Buffer.from(envelope.ciphertext,"base64");
  altered[0] ^= 1;
  const tampered = await readFile(asFile({...envelope, ciphertext:altered.toString("base64")}));
  await assert.rejects(tampered(password));
  await assert.rejects(serialize(profiles, ""));
});

test("limits and whole-list validation precede file reads and writes", async () => {
  let calls = 0;
  for (const size of [0,1048577]) await assert.rejects(readFile({ size, text() { calls++; } }));
  await assert.rejects(readFile(new Blob(["{bad"])));
  for (const list of [null, {}, [], Array(101).fill(git), [git, null], [git,{type:"webdav"}],
    ...[{url:"file:///x"}, {url:123}, {password:{}}, {strategy:"other"}, {localRoot:[]},
      {syncInterval:0}, {enabled:1}, {label:"x".repeat(4097)}, {bookmark_file_type:"bad"}]
      .map(change => [drive, {...git,...change}])])
    await assert.rejects(importBatch(list, () => calls++, () => calls++));
  assert.equal(calls, 0);
  assert.equal(prepareImport(Array(100).fill(git)).length, 100);
});

test("retries continue at the failed profile and a failed refresh never repeats writes", async () => {
  const saved = ["existing"];
  let attempts = 0, reloads = 0;
  const partial = await importBatch(profiles, async data => {
    if (++attempts === 2) throw new Error("private");
    saved.push(data.type);
    return {id:data.type};
  }, async () => { if (++reloads === 2) throw new Error("private"); });
  assert.deepEqual(partial.ids, ["git"]);
  const stale = await partial.retry();
  assert.deepEqual(stale.ids, ["git","google-drive"]);
  const done = await stale.retry();
  assert.equal(done.retry, null);
  assert.deepEqual(saved, ["existing","git","google-drive"]);
});

test("a lost import acknowledgement and concurrent retries preserve one ID per input position", async () => {
  const {profileStore} = require("../sync/engine/profiles.cjs");
  const state = {};
  const store = profileStore({
    get:async key => ({[key]:state[key]}),
    set:async patch => Object.assign(state,patch),
  });
  let lost = true;
  const partial = await importBatch([drive,drive], async data => {
    const id = await store.create({...data,refreshToken:null});
    if (lost) { lost = false; throw Error("response lost after storage commit"); }
    return {id};
  }, async () => {});
  const [first,second] = await Promise.all([partial.retry(),partial.retry()]);
  assert.deepEqual(first.ids,second.ids);
  assert.equal(new Set(first.ids).size,2);
  assert.deepEqual(Object.keys(await store.read()),first.ids);
});

test("an interrupted profile removal never leaves the deleted profile's data behind", async () => {
  const {profileStore} = require("../sync/engine/profiles.cjs");
  const state = {"superSync:accounts":JSON.stringify({a:drive,b:git}),
    "superSync:engine[a]":{backups:[{local:{title:"private"}}]},
    "superSync:bookmarks[a].cache":{children:[{title:"private"}]}};
  let interrupted = true;
  const store = profileStore({
    get:async key => ({[key]:state[key]}),
    set:async patch => Object.assign(state,patch),
    remove:async keys => {
      if (interrupted) throw Error("cleanup unavailable");
      for (const key of keys) delete state[key];
    },
  });
  await assert.rejects(store.remove("a"),/cleanup unavailable/);
  assert.deepEqual(await store.read(),{b:git});
  assert.equal(state["superSync:engine[a]"],null);
  assert.equal(state["superSync:bookmarks[a].cache"],null);
  interrupted = false;
  await store.remove("a");
  assert.deepEqual(Object.keys(state),["superSync:accounts"]);
});

test("only encrypted Drive selections transfer the shared client, never session tokens", async () => {
  const google = {googleClientId:"marker-id",googleClientSecret:"marker-secret"};
  const clients = {...google,refreshToken:"marker-refresh",accessToken:"marker-access",other:"marker-other"};
  for (const [list,key,source] of [[profiles,null,clients],[[git],password,clients],
    [profiles,password,{googleClientId:google.googleClientId}]]) {
    const read = await readFile(new Blob([await serialize(list,key,source)]));
    const data = key ? await read(key) : read;
    assert.ok(Array.isArray(data));
    assert.doesNotMatch(JSON.stringify(data), /marker-(id|secret)/);
  }
  const bytes = await serialize(profiles,password,clients);
  assert.doesNotMatch(Buffer.from(bytes).toString(), /marker/);
  const unlock = await readFile(new Blob([bytes]));
  const payload = await unlock(password);
  assert.deepEqual(payload.google,google);
  assert.doesNotMatch(JSON.stringify(payload), /marker-(access|refresh|other)/);
  await assert.rejects(readFile(asFile(payload)), /InvalidBackup/);
  const [plain] = prepareImport(await readFile(asFile([{...drive,...google,google}])));
  assert.doesNotMatch(JSON.stringify(plain), /marker-(id|secret)/);
});

test("encrypted folder paths match complete segments across devices and never trust file IDs", async () => {
  const {resolveFolders} = require("../sync/source/backup-folders.cjs");
  const tree = id => [{id:"0",title:"",children:[{id:"bar",title:"Bar",children:[
    {id,title:"A/ç%  ",children:[{id:"ignore",title:"private",url:"https://private.test"}]},
    {id:"link",title:"A/ç%  ",url:"https://example.test"},
    {id:"empty",title:"",children:[]},
  ]}]}];
  const list = [git,drive,{...git,localRoot:"0"},{...git,localRoot:"empty"}];
  const plain = await serialize(list,null,null,tree("123"));
  assert.doesNotMatch(Buffer.from(plain).toString(),/folderPath|A\/ç/);
  const bytes = await serialize(list,password,null,tree("123"));
  assert.doesNotMatch(Buffer.from(bytes).toString(),/folderPath|A\/ç/);
  const decrypted = await (await readFile(new Blob([bytes])))(password);
  assert.deepEqual(decrypted[0].folderPath,["Bar","A/ç%  "]);
  assert.doesNotMatch(JSON.stringify(decrypted),/123|private|ignore/);
  assert.equal(decrypted[1].folderPath,undefined);
  const roots = await resolveFolders(decrypted,tree("new"),()=>assert.fail());
  const saved = [];
  await importBatch(decrypted,async data=>{saved.push(data);return {id:"x"};},async()=>{},roots);
  assert.deepEqual(saved.map(d=>d.localRoot),["new","tabs","0","empty"]);
  assert.ok(saved.every(d=>!d.enabled && !("folderPath" in d)));
  assert.equal(prepareImport([{...git,folderPath:["Bar"],localRoot:"bar"}])[0].localRoot,null);
  const duplicate = tree("new");
  duplicate[0].children.push(...tree("other")[0].children);
  const manual = await resolveFolders([decrypted[0]],duplicate,({duplicate})=>{
    assert.equal(duplicate,true);return "other";
  });
  assert.deepEqual(manual,["other"]);
  assert.equal(await resolveFolders([git],tree("new"),()=>null),null);
  await assert.rejects(resolveFolders([{folderPath:[42]}],tree("new"),()=>assert.fail()),/InvalidBackup/);
});
