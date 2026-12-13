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
  for (const name of ["icons","_locales","sync/js","sync/html","vpn/img","vpn/js","vpn/locales","vpn/engine/routing.js"])
    if (fs.existsSync(path.join(root,name))) copy(name);
}
module.exports = {stage};
