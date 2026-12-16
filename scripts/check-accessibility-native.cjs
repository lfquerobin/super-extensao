// A 640×480 display at 2x density exposes a 320×240 CSS viewport.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium} = require("playwright");
const file = name => path.join(__dirname, "..", name);

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({viewport:{width:320,height:240},deviceScaleFactor:2});
    await page.setContent(`
      <button class="ui-button" id="open">Preferências</button>
      <dialog class="ui-modal" aria-label="Preferências">
        <button id="hidden" style="display:none">Oculto</button>
        <div class="ui-search ui-focus-within">
          <input class="ui-control" aria-label="Pesquisar" id="search">
          <button class="ui-button" id="clear">Limpar</button>
        </div>
        <div id="feedback"></div>
        <button id="done" class="ui-button ui-button-primary">Concluído</button>
        <span inert><button>Inativo</button></span>
      </dialog>`);
    for (const name of ["ui-components.css", "ui-theme.css"]) {
      await page.addStyleTag({content:fs.readFileSync(file(name),"utf8").replace(/@import[^;]+;/g, "")});
    }
    for (const name of ["ui/modal.js", "ui/async-state.js"]) await page.addScriptTag({path:file(name)});
    await page.evaluate(() => {
      const dialog = document.querySelector("dialog");
      document.getElementById("open").onclick = () => {
        const close = SuperModal.openModal(dialog, () => close(), document.querySelector("#hidden"));
      };
    });
    const focused = () => page.evaluate(() => document.activeElement.id);
    const key = name => page.keyboard.press(name);
    for (const forcedColors of ["none","active"]) {
      await page.emulateMedia({forcedColors});
      await page.focus("#open");
      await key("Enter");
      assert.equal(await focused(), "search");
      await key("Tab");
      assert.equal(await focused(), "clear");
      assert.equal(await page.locator("#clear").evaluate(el => getComputedStyle(el).outlineStyle), "solid");
      const symbols = await page.evaluate(() => {
        const host = document.querySelector("#feedback");
        return ["warning", "error", "success"].map(kind => {
          SuperAsyncState.renderAsyncState(host, {kind, text:"Configuração".repeat(24)});
          return getComputedStyle(host.querySelector("p"), "::before").content;
        });
      });
      assert.equal(new Set(symbols).size, 3);
      assert.ok(!symbols.includes("none"));
      await key("Tab");
      assert.equal(await focused(), "done");
      const bounds = await page.locator("dialog").evaluate(dialog => {
        const item = document.activeElement.getBoundingClientRect(), box = dialog.getBoundingClientRect();
        return {fits:dialog.scrollWidth <= dialog.clientWidth,
          visible:item.top >= box.top && item.bottom <= box.bottom};
      });
      assert.deepEqual(bounds, {fits:true, visible:true});
      await key("Tab");
      assert.equal(await focused(), "search");
      await key("Shift+Tab");
      assert.equal(await focused(), "done");
      await key("Escape");
      assert.equal(await focused(), "open");
      console.log("PASS shared feedback symbols, keyboard focus, dialog reflow at 320 CSS px, forced colors", forcedColors);
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
