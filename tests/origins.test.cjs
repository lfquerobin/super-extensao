const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {checkOrigins,product}=require("../scripts/check-origins.cjs");
test("installed code, imports and locked dependencies exclude upstream extension packages",()=>{
  for(const item of ["floccus","../vendor/tabliss-source/entry.js","https://github.com/kuuloa-llc/auto-clear-history-on-exit.git","@proton/proton-vpn-browser-extension"]) assert.match(item,product);
  for(const item of ["isomorphic-git","https://account.proton.me","newtab/engine/catalog.ts"]) assert.doesNotMatch(item,product);
  checkOrigins();
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "super-origins-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function write(name, value) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  }
  for (const dir of ["", "sync/", "vpn/", "newtab/"]) {
    write(dir + "package.json", {});
    write(dir + "package-lock.json", { packages: { "": {} } });
  }
  for (const file of ["src/cleanup/cleanup.js", "i18n.js", "_locales/en/messages.json", "_locales/pt_BR/messages.json"]) write(file, {});
  return { check: () => checkOrigins(root), write };
}

test("origin check rejects aliases, overrides, scoped dependencies and transitive lock entries", t => {
  const { check, write } = fixture(t);
  for (const value of [
    { optionalDependencies: { helper: "npm:floccus@5" } },
    { peerDependencies: { "@tabliss/core": "*" } },
    { scripts: { install: "npm install auto-clear-history-on-exit" } },
    { overrides: { helper: { core: "github:ProtonVPN/proton-vpn-browser-extension" } } },
  ]) {
    write("vpn/package.json", value);
    assert.throws(check, /vpn\/package.json/);
  }
  write("vpn/package.json", {});
  write("sync/package-lock.json", { packages: { "node_modules/helper": { dependencies: { alias: "npm:tabliss@2" } } } });
  assert.throws(check, /sync\/package-lock.json/);
});

test("origin check inspects worker scripts, imports, manifests and remote references", t => {
  const { check, write } = fixture(t);
  for (const source of [
    'importScripts("host.js", "floccus/runtime.js")',
    'import(/* lazy */ `../tabliss/main.js`)',
    'require.resolve("..\\\\kuuloa\\\\background.js")',
    'new Worker("./auto-clear-history-on-exit/worker.js")',
    'fetch("https://api.tabliss.io/example")',
    'const url = "https://raw.githubusercontent.com/floccusaddon/floccus/main/loader.js"',
    'const url = "https://cdn.jsdelivr.net/gh/joelshepherd/tabliss@2/file.js"',
    'const worker = "chrome-extension://hfdaikgklefacppkadgkncadaoehnlla/background.js"',
    '@import url("./tabliss/theme.css")',
  ]) {
    write("newtab/app.js", source);
    assert.throws(check, /newtab\/app.js/, source);
  }
  write("newtab/app.js", "");
  write("src/popup/tools-popup.js", 'import("floccus/runtime.js")');
  assert.throws(check, /src\/popup\/tools-popup.js/);
  write("src/popup/tools-popup.js", "");
  write("manifest.json", { content_scripts: [{ js: ["floccus/main.js"] }] });
  assert.throws(check, /manifest.json/);
});

test("origin check preserves storage, filenames, licensed notices and provider endpoints", t => {
  const { check, write } = fixture(t);
  write("newtab/app.js", 'const keys = ["tabliss/config", "tabliss/cache", "tabliss.json", "floccus"]; fetch("https://account.proton.me")');
  write("vpn/THIRD-PARTY-NOTICES.txt", "https://github.com/ProtonVPN/proton-vpn-browser-extension");
  write("sync/package.json", { dependencies: { "isomorphic-git": "^1" } });
  assert.doesNotThrow(check);
});
