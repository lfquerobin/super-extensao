const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const catalog = require("../ui/catalog.json");

const primitives = new Set(Object.values(catalog).map(item => item.class));
const root = path.resolve(__dirname, "..");

// Keep a native file input for the hidden picker accessed through a Vue ref.
function inspect(file, source) {
  const issues = [];
  function check(name, attrs, offset) {
    const line = source.slice(0, offset).split("\n").length;
    const key = name.replace(/^(?:ui\.)?ui-?/i, "").toLowerCase();
    const shared = /^(?:ui-|(?:ui\.)?Ui[A-Z])/.test(name);
    const classes = attrs.match(/(?:^|\s)class(?:Name)?\s*=\s*(?:\{\s*)?["'`]([^"'`}]*)/)?.[1]?.split(/\s+/) || [];
    if (shared && classes.includes(catalog[key]?.class))
      issues.push(file + ":" + line + " redundant " + catalog[key].class);
    const picker = name === "input" && /\btype=["']file["']/.test(attrs) && /(?:^|\s)hidden(?:\s|$)/.test(attrs);
    if ((!picker && ["button","input","select","textarea","form","fieldset"].includes(name)) ||
        (name === "label" &&
        (classes.some(token => primitives.has(token)) || /\brole=["']switch["']/.test(attrs))))
      issues.push(file + ":" + line + " use the shared adapter for " + name);
  }
  if (file.endsWith(".tsx")) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
        check(node.tagName.getText(tree), node.attributes.getText(tree), node.getStart(tree));
      ts.forEachChild(node, visit);
    }
    visit(tree);
  } else {
    for (const match of source.matchAll(/<(ui-[a-z]+|Ui\w+|button|input|select|textarea|form|fieldset|label)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g))
      check(match[1], match[2], match.index);
  }
  return issues;
}

function checkSources() {
  const issues = [];
  function walk(folder, suffix) {
    for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes:true})) {
      const file = folder + "/" + entry.name;
      if (entry.isDirectory()) walk(file, suffix);
      else if (suffix.test(file) && !file.includes(".test."))
        issues.push(...inspect(file, fs.readFileSync(path.join(root, file), "utf8")));
    }
  }
  walk("ui/templates", /\.html$/);
  walk("sync/source", /\.vue$/);
  walk("vpn/source", /\.js$/);
  walk("newtab/editor", /\.tsx$/);
  walk("newtab/src", /\.tsx$/);
  return issues;
}

if (require.main === module) {
  const issues = checkSources();
  if (issues.length) {
    console.error(issues.join("\n"));
    process.exitCode = 1;
  } else console.log("Shared component checks passed");
}
module.exports = {inspect, checkSources};
