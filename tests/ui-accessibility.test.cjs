const {test} = require("node:test");
const assert = require("node:assert/strict");
const {JSDOM} = require("jsdom");
const {openModal} = require("../ui/modal.js");
const {applyStatePresentation, renderAsyncState} = require("../ui/async-state.js");
const {create} = require("../ui/dom.cjs");
const {renderUi} = require("../ui/render.cjs");
const fixture = require("./helpers/vue.cjs");

test("ARIA booleans keep both values without changing native disabled attributes", () => {
  const dom = new JSDOM(renderUi("<ui-notice>Status</ui-notice>"));
  try {
    const doc = dom.window.document;
    const button = create("button", {attrs: {"aria-pressed":false, "aria-expanded":true, disabled:false}}, "Menu", doc);
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(button.disabled, false);
    assert.equal(doc.querySelector("[role=status]").getAttribute("aria-atomic"), "true");
  } finally { dom.window.close(); }
});

test("notice transitions release busy state and announce the whole message with the right priority", () => {
  const dom = new JSDOM('<p class="custom" aria-live="polite"></p>');
  try {
    const status = dom.window.document.querySelector("p");
    for (const kind of ["loading", "error", "loading", "warning", "success", "empty"]) {
      applyStatePresentation(status, kind);
      assert.equal(status.getAttribute("aria-busy"), String(kind === "loading"));
      assert.equal(status.getAttribute("aria-atomic"), "true");
      assert.equal(status.getAttribute("role"), kind === "error" ? "alert" : "status");
      assert.equal(status.hasAttribute("aria-live"), false);
      assert.equal(status.dataset.state, kind);
      assert.ok(status.classList.contains("custom"));
      for (const style of ["error", "success", "warning"]) {
        assert.equal(status.classList.contains("ui-notice-" + style), style === kind);
      }
    }
    status.setAttribute("aria-live", "off");
    applyStatePresentation(status, "error");
    assert.equal(status.getAttribute("aria-live"), "off");
  } finally { dom.window.close(); }
});

test("retry keeps keyboard focus across a translated error, without stealing it from another control", () => {
  const dom = new JSDOM('<input><div></div>');
  try {
    const doc = dom.window.document, host = doc.querySelector("div"), outside = doc.querySelector("input");
    outside.focus();
    const error = {kind:"error", text:"Failed", retry:"Retry"};
    renderAsyncState(host, error);
    assert.equal(doc.activeElement, outside);
    host.querySelector("button").focus();
    let retries = 0;
    renderAsyncState(host, {...error, text:"Falha", retry:"Tentar novamente"}, () => retries++);
    assert.equal(doc.activeElement, host.querySelector("button"));
    doc.activeElement.click();
    assert.equal(retries, 1);
    assert.equal(host.querySelector("[role=alert]").getAttribute("aria-atomic"), "true");
  } finally { dom.window.close(); }
});

test("modal skips hidden, disabled, negative tabindex and inert controls and follows disclosure changes", () => {
  const dom = new JSDOM(`<button id="trigger">Open</button><dialog>
    <button hidden id="hidden">Not available</button><input type="hidden">
    <fieldset disabled><button>Disabled</button></fieldset><div inert><button>Pending</button></div>
    <button tabindex="-1">Programmatic</button><button style="display:none">Invisible</button>
    <a href="#first" id="first">First</a>
    <details><summary>More</summary><button id="expanded">Option</button></details>
    <span style="visibility:hidden"><button>Invisible</button></span>
  </dialog>`, {pretendToBeVisual:true});
  try {
    const doc = dom.window.document, dialog = doc.querySelector("dialog");
    doc.getElementById("trigger").focus();
    let dismissed = 0;
    const close = openModal(dialog, () => dismissed++, doc.getElementById("hidden"));
    const send = (key, attrs) => doc.activeElement.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {key, cancelable:true, bubbles:true, ...attrs}));
    assert.equal(doc.activeElement.id, "first");
    send("Tab", {shiftKey:true});
    assert.equal(doc.activeElement.tagName, "SUMMARY");
    send("Tab");
    assert.equal(doc.activeElement.id, "first");
    dialog.querySelector("details").open = true;
    send("Tab", {shiftKey:true});
    assert.equal(doc.activeElement.id, "expanded");
    send("Escape", {isComposing:true});
    doc.activeElement.addEventListener("keydown", event => event.preventDefault(), {once:true});
    send("Escape");
    assert.equal(dismissed, 0);
    send("Escape");
    assert.equal(dismissed, 1);
    close();
    assert.equal(doc.activeElement.id, "trigger");
  } finally { dom.window.close(); }
});

test("Vue notices match the common role, busy state and status class on updates", async () => {
  const f = fixture();
  try {
    const vm = f.mount({
      data: () => ({kind: "loading"}),
      render() {
        return f.Vue.h(f.Vue.resolveComponent("UiNotice"), {kind:this.kind,class:"custom"},
          {default: () => [this.kind]});
      },
    });
    const el = f.w.document.querySelector(".custom");
    assert.equal(el.getAttribute("role"), "status");
    assert.equal(el.getAttribute("aria-busy"), "true");
    vm.kind = "error";
    await f.Vue.nextTick();
    assert.equal(el.getAttribute("role"), "alert");
    assert.equal(el.getAttribute("aria-busy"), "false");
    assert.equal(el.getAttribute("aria-atomic"), "true");
    assert.ok(el.classList.contains("ui-notice-error"));
    assert.equal(el.dataset.state, "error");
  } finally { f.close(); }
});

test("the selected radio is the tab stop for its group in both directions", () => {
  const dom = new JSDOM(`<dialog>
    <input type="radio" name="folder">
    <input type="radio" name="folder" id="selected" checked>
    <input type="radio" name="folder">
    <button id="exit">Close</button>
  </dialog>`, {pretendToBeVisual:true});
  try {
    const doc = dom.window.document, close = openModal(doc.querySelector("dialog"), () => {});
    const tab = shiftKey => doc.activeElement.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {key:"Tab", bubbles:true, cancelable:true, shiftKey}));
    assert.equal(doc.activeElement.id, "selected");
    tab(true);
    assert.equal(doc.activeElement.id, "exit");
    tab(false);
    assert.equal(doc.activeElement.id, "selected");
    close();
  } finally { dom.window.close(); }
});
