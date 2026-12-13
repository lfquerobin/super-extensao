// Use the production catalog and dialog lifecycle in widget integration tests.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const ts = require("typescript");
const file = path.resolve(__dirname, "../newtab/src/ui/index.tsx");
const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
    esModuleInterop: true, target: ts.ScriptTarget.ES2020,
  },
});
vm.runInNewContext(outputText, { exports, require: createRequire(file) }, { filename: file });
