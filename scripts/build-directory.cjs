const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

module.exports = function buildDirectory(moduleName) {
  // Webpack reserves ! for loader chains. Some Windows containers include it in TEMP.
  let parent = os.tmpdir();
  if (parent.includes("!")) {
    parent = path.resolve(__dirname, "../work");
    fs.mkdirSync(parent, {recursive:true});
  }
  return fs.mkdtempSync(path.join(parent, "super-" + moduleName + "-"));
};
