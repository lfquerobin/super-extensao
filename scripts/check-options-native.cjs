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
    await popup.locator("#quickClear").waitFor();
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
    await popup.click("#quickClear");
    await popup.locator('[data-confirm="cancel"]').click();
    assert.equal(await worker.evaluate(async()=> (await chrome.storage.local.get("popupHeight")).popupHeight),400);
    assert.deepEqual(errors,[]);
    console.log("PASS settings handoff, 100 sites, sidebar, search, focus, persistence, pause and quick confirmation");
  } finally { await context.close(); }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
