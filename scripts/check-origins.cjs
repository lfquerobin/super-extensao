const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const product = /(?:^|[\\/:\s"'=])@?(?:kuuloa|auto-clear-history-on-exit|tabliss|floccus|proton-vpn-browser-extension|protonvpn-browser-extension)(?:-source)?(?=[\\/\s.#?@"']|$)/i;
const upstreamHost = /\bapi\.tabliss\.io\b|chrome-extension:\/\/hfdaikgklefacppkadgkncadaoehnlla\b|(?:github\.com|raw\.githubusercontent\.com|cdn\.jsdelivr\.net\/gh)\/(?:kuuloa-llc\/auto-clear-history-on-exit|joelshepherd\/tabliss|floccusaddon\/floccus|protonvpn\/proton-vpn-browser-extension)\b/i;
const dependencyGroups = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "overrides"];
function checkDependencyMap(map, location, findings) {
  for (const [key, value] of Object.entries(map || {})) {
    if (product.test(key) || (typeof value === "string" && (product.test(value) || upstreamHost.test(value)))) {
      findings.push(location + " " + key);
    }
    if (value && typeof value === "object") checkDependencyMap(value, location + " " + key, findings);
  }
}
function checkOrigins(base = root) {
  const findings = [];
  const read = file => fs.readFileSync(path.join(base,file),"utf8");
  for (const dir of ["", "sync/", "vpn/", "newtab/"]) {
    const lock = JSON.parse(read(dir + "package-lock.json"));
    for (const [key,entry] of Object.entries(lock.packages)) {
      if (key && [key,entry.name,entry.resolved].some(value=>value && product.test(value))) findings.push(dir+key);
      for (const group of dependencyGroups) checkDependencyMap(entry[group], dir+"package-lock.json "+key, findings);
    }
    const pkg = JSON.parse(read(dir + "package.json"));
    for (const group of [...dependencyGroups,"scripts"]) checkDependencyMap(pkg[group], dir+"package.json", findings);
  }
  function inspect(folder) {
    for (const entry of fs.readdirSync(path.join(base,folder),{withFileTypes:true})) {
      const file = folder + entry.name;
      if (entry.isDirectory()) {
        if (["node_modules","dist","coverage"].includes(entry.name)) continue;
        if (folder || ["newtab","sync","vpn","scripts","src","ui","vendor"].includes(entry.name)) inspect(file+"/");
        continue;
      }
      if (file !== "manifest.json" && (!/\.(?:[cm]?[jt]sx?|vue|s[ac]ss|css|html)$/.test(file) || file.endsWith(".test.ts"))) continue;
      if (product.test(file)) findings.push(file);
      const source = read(file);
      if (upstreamHost.test(source)) findings.push(file);
      if (file === "manifest.json") {
        const manifest = JSON.parse(source);
        const entries = [
          manifest.background?.service_worker,
          manifest.action?.default_popup,
          ...Object.values(manifest.chrome_url_overrides ?? {}),
          ...(manifest.content_scripts ?? []).flatMap(script => [...(script.js ?? []), ...(script.css ?? [])]),
        ];
        if (entries.some(value => value && product.test(value))) findings.push(file);
      }
      // Check executable references, never free-form text, historical notices or storage keys.
      for (const match of source.matchAll(/(?:\bfrom\s*|\b(?:require|importScripts|import|require\.resolve|fetch|new\s+(?:Worker|URL))\s*\(?\s*|@(?:import|use|forward)\s+|\b(?:src|href)\s*=\s*|\burl\(\s*)(?:\/\*[^*]*\*\/\s*)?["'`]([^"'`\r\n]+)["'`]/gi)) {
        if (product.test(match[1])) findings.push(file);
      }
      // Every argument to importScripts loads code, including those after a local bootstrap.
      for (const call of source.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)) {
        if (product.test(call[1])) findings.push(file);
      }
      if (/vendor[\\/](?:floccus|tabliss|proton|kuuloa)-source/i.test(source)) findings.push(file);
    }
  }
  inspect("");
  for (const file of ["src/cleanup/cleanup.js","_locales/en/messages.json","_locales/pt_BR/messages.json","i18n.js"]) {
    if (/Auto Clear History|Kuuloa/i.test(read(file))) findings.push(file);
  }
  if (findings.length) throw Error("Unexpected extension dependency: "+[...new Set(findings)].join(", "));
}
if (require.main === module) {
  checkOrigins();
  console.log("No imports or packages from upstream extensions");
}
module.exports = {checkOrigins,product};
