const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ts = require("typescript");
const { JSDOM } = require("jsdom");
const React = require("../newtab/node_modules/react");
const { act } = require("../newtab/node_modules/react-dom/test-utils");
const { createRoot } = require("../newtab/node_modules/react-dom/client");

test("hidden tabs pause display clocks, keep cache time and resume immediately", async () => {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual:true });
  const { window } = dom;
  const { document } = window;
  const original = { window:global.window, document:global.document, IS_REACT_ACT_ENVIRONMENT:global.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(global, { window, document, IS_REACT_ACT_ENVIRONMENT:true });
  let hidden = false, now = 1000, scheduled;
  Object.defineProperty(document, "hidden", {get:() => hidden});
  const source = fs.readFileSync(path.join(__dirname, "../newtab/src/contexts/time.tsx"), "utf8");
  const { outputText } = ts.transpileModule(source, {fileName:"time.tsx", compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020, jsx:ts.JsxEmit.React, esModuleInterop:true,
  }});
  const clock = {};
  const mocks = {react:React, "date-fns-tz":{}, "../../engine/time":{zonedTime:date => date},
    "../lib/db/react":{useValue:() => "UTC"}, "../db/state":{}};
  const root = createRoot(document.getElementById("root"));
  try {
    vm.runInNewContext(outputText, {exports:clock, require:id => mocks[id], document,
      Date:class extends Date { constructor(){super(now);} },
      window:{setTimeout(fn){scheduled=fn; return 1;}, clearTimeout(){scheduled=undefined;}}});
    const display = [], cache = [];
    function Sample({context, values}) {
      values.push(React.useContext(context).absolute.getTime());
      return null;
    }
    await act(async () => root.render(React.createElement(clock.default, null,
      React.createElement(Sample,{context:clock.DisplayTimeContext, values:display}),
      React.createElement(Sample,{context:clock.TimeContext, values:cache}))));
    const count = display.length;
    hidden = true;
    await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
    now = 3000;
    await act(async () => scheduled());
    assert.equal(display.length, count);
    assert.equal(cache.at(-1), now);
    hidden = false;
    now = 4200;
    await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
    assert.equal(display.at(-1), now);
    assert.equal(cache.at(-1), now);
  } finally {
    await act(async () => root.unmount());
    Object.assign(global, original);
    window.close();
  }
  assert.equal(scheduled, undefined);
});
