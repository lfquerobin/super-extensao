const {test} = require("node:test");
const assert = require("node:assert/strict");
const {IDBFactory} = require("fake-indexeddb");
const ts = require("typescript"), vm = require("node:vm"), fs = require("node:fs");
const source = fs.readFileSync(require.resolve("../newtab/src/plugins/widgets/bookmarkMap/repositoryVault.ts"), "utf8");
const compiled = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
function device(indexedDB) {
  const exports = {};
  const requireVault = require("node:module").createRequire(require.resolve("../newtab/src/plugins/widgets/bookmarkMap/repositoryVault.ts"));
  vm.runInNewContext(compiled, {indexedDB,exports,require:requireVault});
  return exports;
}
test("two tabs share a non-extractable key across restarts, with different ciphertext on every save",async()=>{
  const db = new IDBFactory();
  const repo = "user/book", secret = "dummy-token-for-tests";
  const [first,second] = await Promise.all([device(db).sealToken(repo,secret),device(db).sealToken(repo,secret)]);
  const next = device(db);
  for (const value of [first,second]) {
    assert.equal(await next.openToken(repo,JSON.parse(JSON.stringify(value))),secret);
    assert.doesNotMatch(JSON.stringify(value),/dummy-token/);
  }
  assert.notDeepEqual(first.iv,second.iv);
  const key = await new Promise((resolve,reject)=>{
    const open = db.open("super-github-vault");
    open.onerror = reject;
    open.onsuccess = ()=>{
      const get=open.result.transaction("keys").objectStore("keys").get("device");
      get.onsuccess=()=>resolve(get.result);
      get.onerror=reject;
      open.result.close();
    };
  });
  assert.equal(key.extractable,false);
  assert.equal(key.algorithm.name,"AES-GCM");
  assert.equal(key.algorithm.length,256);
});
test("copied or modified credentials fail closed for another device or repository",async()=>{
  const vault=device(new IDBFactory());
  const value=await vault.sealToken("user/book","test-only");
  await assert.rejects(device(new IDBFactory()).openToken("user/book",value));
  await assert.rejects(vault.openToken("user/other",value));
  value.data[0]^=1;
  await assert.rejects(vault.openToken("user/book",value));
});
