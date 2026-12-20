// Installed extension, isolated profile. Exercise the handoff with a long list.
const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium} = require("playwright");
const wait = require("./wait-for-browser.cjs");
async function test() {
  const root = path.resolve(__dirname, "..");
  const context = await chromium.launchPersistentContext("", {
    executablePath:process.env.CHROMIUM_PATH, headless:true, ignoreDefaultArgs:["--disable-extensions"],
    args:[`--disable-extensions-except=${root}`,`--load-extension=${root}`, "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  try {
    const errors = [];
    context.on("weberror", event => errors.push(event.error().message));
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await wait(worker,async()=>!!(await chrome.storage.local.get("installDate")).installDate);
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({"tabliss/config/locale":"pt-BR"});
      await chrome.storage.local.set({popupHeight:400, enabled:false,
        excludedSites:Array.from({length:100},(_,i)=> "site"+i+".example.test")});
    });
    const popup = await context.newPage();
    await popup.goto(new URL("/popup.html",worker.url()).href);
    await popup.locator("#domainList li").first().waitFor({state:"attached"});
    assert.equal(await popup.locator("#quickClear").count(), 0);
    await popup.click("#tab-exceptions");
    await popup.locator("#domainList li:nth-child(100)").waitFor({state:"attached"});
    const [settings] = await Promise.all([context.waitForEvent("page"),popup.click("#openOptions")]);
    await settings.setViewportSize({width:1180,height:820});
    await settings.locator("#domainList li:nth-child(100)").waitFor({state:"attached"});
    assert.equal(new URL(settings.url()).pathname,"/options.html");
    assert.equal(await settings.locator("body").getAttribute("data-active-tab"),"exceptions");
    assert.equal(await settings.locator("#popupResize").count(),0);
    assert.ok(await settings.evaluate(()=>document.body.offsetHeight===innerHeight &&
      document.querySelector(".main-nav").getBoundingClientRect().right <= document.querySelector("main").getBoundingClientRect().left));
    const search = settings.locator("#settingsSearch");
    await settings.keyboard.press("Control+k");
    assert.ok(await search.evaluate(el=>el===document.activeElement));
    await search.fill("ultima aba");
    await search.press("ArrowDown");
    await settings.keyboard.press("Enter");
    await settings.locator("#tabGuardEnabled:focus").waitFor();
    await wait(settings,async()=> (await chrome.storage.local.get("popupView")).popupView.tab==="tabs");
    await settings.reload();
    await settings.locator("#panel-tabs").waitFor();
    await settings.selectOption("#language","en");
    await settings.waitForFunction(()=>document.documentElement.lang==="en");
    for (const width of [320,390,760,1280]) {
      await settings.setViewportSize({width,height:700});
      await search.fill("cookies");
      await settings.locator("#settingsMatches button").first().waitFor();
      await search.press("Escape");
      assert.equal(await search.inputValue(),"");
      assert.ok(await settings.evaluate(()=> [document.body,document.querySelector("header"),
        document.querySelector(".main-nav"),document.querySelector("main")].every(el=>el.scrollWidth<=el.clientWidth+1)), "overflow at "+width);
    }
    await settings.click("#section-cleanup");
    await settings.click("#tab-cleanup");
    await settings.click("#pauseToggle");
    await settings.click('[data-duration="30"]');
    await settings.locator("#pauseRow").waitFor();
    await settings.click("#resume");
    await settings.locator("#pauseRow").waitFor({state:"hidden"});
    await popup.bringToFront();
    await popup.click("#tab-cleanup");
    await popup.click("#clearNow");
    await popup.locator('[data-confirm="cancel"]').click();
    assert.equal(await worker.evaluate(async()=> (await chrome.storage.local.get("popupHeight")).popupHeight),400);
    await popup.click("#tab-sync");
    await popup.locator("#syncSubmenu a").nth(1).click();
    await popup.locator(".sync-service").nth(1).click();
    const next = popup.locator(".sync-wizard .form-buttons button.ui-button-primary");
    await next.click();
    await popup.fill(".sync-wizard input","Draft Git");
    await next.click();
    const fields = popup.locator(".sync-wizard input");
    const values = ["https://example.test/repo.git","draft-user","fixture-secret-273"];
    for (const [index,value] of values.entries()) await fields.nth(index).fill(value);
    const [wizard] = await Promise.all([context.waitForEvent("page"),popup.click("#openOptions")]);
    const inputs = wizard.locator(".sync-wizard input");
    await wizard.locator('.sync-wizard input[type="password"]').waitFor();
    assert.deepEqual(await inputs.evaluateAll(nodes=>nodes.map(node=>node.value)),values);
    assert.equal(new URL(wizard.url()).search,"");
    assert.equal(new URL(wizard.url()).hash,"#/new");
    assert.ok(await wizard.evaluate(async secret => {
      const data = await Promise.all([chrome.storage.local.get(null),chrome.storage.sync.get(null),
        chrome.storage.session.get(null)]);
      return !JSON.stringify([data,localStorage,sessionStorage,history.state,location.href]).includes(secret);
    },values[2]));
    await wizard.click(".sync-wizard .form-buttons button:not(.ui-button-primary)");
    assert.equal(await inputs.first().inputValue(),"Draft Git");
    await wizard.reload();
    await wizard.locator(".sync-service").first().waitFor();
    assert.equal(await wizard.locator(".sync-service").first().getAttribute("aria-pressed"),"true");
    console.log("PASS one-time profile draft transfer, masked password and reload");
    assert.deepEqual(errors,[]);
    console.log("PASS settings handoff, 100 sites, sidebar, search, focus, persistence, pause and cleanup confirmation");
  } finally { await context.close(); }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
