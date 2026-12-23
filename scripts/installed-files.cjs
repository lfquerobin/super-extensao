const fs = require("node:fs");
const path = require("node:path");

// Only browser assets and their notices. Never include build inputs or local .env files.
function stage(root, output) {
  const copy = name => {
    const target = path.join(output, name);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.cpSync(path.join(root, name), target, {recursive: true});
  };
  for (const directory of ["", "ui", "newtab", "sync", "vpn"]) {
    for (const item of fs.readdirSync(path.join(root,directory), {withFileTypes:true})) {
      if (item.isFile() && /^(?:manifest\.json|managed-storage-schema\.json|LICENSE(?:\.txt)?|THIRD-PARTY-NOTICES\.txt|MODIFICATIONS\.md|.+\.(?:js|css|html|LICENSE\.txt))$/.test(item.name))
        copy(path.join(directory,item.name));
    }
  }
  // WASM is a single audited, locally packaged asset, not a remote script.
  if (fs.existsSync(path.join(root, "newtab/blood-map.wasm"))) copy("newtab/blood-map.wasm");
  // Release 1.9.46 used by the upgrade check still has these files at the root.
  if (fs.existsSync(path.join(root, "src"))) {
    for (const file of [
      "src/cleanup/cleanup.js", "src/tabs/tab-guard.js",
      "src/popup/modules-popup.js", "src/popup/tools-popup.js",
      "src/popup/popup-resize.js", "src/popup/popup-domains.css",
    ]) copy(file);
  }
  for (const name of ["icons","_locales","sync/js","sync/html","vpn/img","vpn/js","vpn/locales","vpn/engine/routing.js"])
    if (fs.existsSync(path.join(root,name))) copy(name);
}
module.exports = {stage};
