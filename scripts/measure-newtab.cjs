// Run with the same NODE_PATH and CHROMIUM_PATH as check-modules-native.cjs.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { chromium } = require("playwright");
const { stage } = require("./installed-files.cjs");

async function measure() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "super-measure-"));
  const extension = path.join(temp, "extension");
  let context;
  try {
    const root = process.env.MEASURE_ROOT || path.resolve(__dirname, "..");
    stage(root, extension);
    context = await chromium.launchPersistentContext(path.join(temp, "profile"), {
      executablePath: process.env.CHROMIUM_PATH, headless: !process.argv.includes("--visible"),
      ignoreDefaultArgs: ["--disable-extensions"],
      args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--load-extension=" + extension],
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await worker.evaluate(() => SuperModuleHost.ready);
    const url = new URL("/newtab/index.html", worker.url()).href;
    const baseline = process.env.BLOOD_MAP_OFF === "1";
    const all = !baseline && process.env.BLOOD_MAP_MODE === "all";
    const target = (motion = false) => url + (motion || baseline || all ? "?" + [motion && "motion", baseline && "blood=off", all && "blood=all"].filter(Boolean).join("&") : "");
    const requests = new Set(), errors = [];
    context.on("request", r => { if (/^https?:/.test(r.url())) requests.add(new URL(r.url()).origin); });
    context.on("weberror", e => errors.push(e.error().message));
    const page = await context.newPage();
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".Dashboard")) return;
        observer.disconnect();
        performance.mark("dashboard-mounted");
      });
      observer.observe(document, { subtree: true, childList: true });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    let readerLoads = 0;
    if (process.argv.includes("--reader")) {
      cdp.on("Debugger.scriptParsed", ({url}) => { if (url.endsWith("/reader.js")) readerLoads++; });
      await cdp.send("Debugger.enable");
    }
    const samples = [];
    for (let i = 0; i < 6; i++) {
      await page.goto(target());
      await page.waitForFunction(() => performance.getEntriesByName("dashboard-mounted").length &&
        performance.getEntriesByName("first-contentful-paint").length);
      const dashboard = await page.evaluate(() => Math.round(performance.getEntriesByName("dashboard-mounted")[0].startTime));
      const fcp = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0].startTime);
      await cdp.send("HeapProfiler.collectGarbage");
      const { metrics } = await cdp.send("Performance.getMetrics");
      const values = Object.fromEntries(metrics.map(m => [m.name, m.value]));
      samples.push({ fcp, dashboard, heapKiB: Math.round(values.JSHeapUsedSize / 1024), nodes: values.Nodes,
        scriptMs: Math.round(values.ScriptDuration * 1000) });
    }
    const warm = samples.slice(1).map(s => s.fcp).sort((a, b) => a - b);
    const assert = require("node:assert/strict");
    assert.equal(readerLoads, 0);
    console.log(JSON.stringify({ version: require(path.join(root,"manifest.json")).version, browser: context.browser()?.version(),
      samples, warmMedianFcpMs: warm[2], requestOrigins: [...requests], errors }));
    if (process.argv.includes("--map")) {
      // Synthetic native API response. Keep the real rendering pipeline and storage.
      await page.evaluate(() => chrome.storage.local.set({"superBookmarkMap/openOnNewTab":true}));
      await page.addInitScript(() => {
        chrome.bookmarks.getTree = callback => {
          const tree = [{ id:"0", title:"", children:[{ id:"2", parentId:"0", title:"Folder",
            children:Array.from({length:10000}, (_, i) => ({
              id:String(i+3), parentId:"2", title:"Example " + i, url:"https://example.invalid/" + i
            })) }] }];
          // In the motion scenario put all links directly on the bookmarks bar.
          // The scroll workload must not depend on hover or expansion state.
          if (new URLSearchParams(location.search).has("motion")) tree[0].children[0].folderType = "bookmarks-bar";
          if (callback) queueMicrotask(() => callback(tree));
          else return Promise.resolve(tree);
        };
      });
      const query = async (el, text) => {
        const start = performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el, text);
        el.dispatchEvent(new Event("input", {bubbles:true}));
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const rows = document.querySelectorAll(".bm-search [role=option]");
        return { ms:Math.round(performance.now()-start), rendered:rows.length,
          total:Number(rows[0]?.getAttribute("aria-setsize")) || rows.length };
      };
      const timings = [], refinements = [];
      for (let i = 0; i < 5; ++i) {
        await page.reload();
        const input = page.locator(".bm-search input");
        await input.waitFor();
        const result = await input.evaluate(query, "example");
        assert.equal(result.total, 10001);
        assert.ok(result.rendered < 40);
        timings.push(result.ms);
        console.log(JSON.stringify({ search: result }));
        if (process.argv.includes("--motion")) {
          await input.evaluate(query, "example 8");
          const refined = await input.evaluate(query, "example 89");
          const expected = Array.from({length:10000}, (_,i) => String(i)).filter(id => id.includes("89")).length;
          assert.equal(refined.total, expected + 1);
          refinements.push(refined.ms);
        }
      }
      console.log(JSON.stringify({medianSearchMs: timings.sort((a,b) => a-b)[2],
        medianRefineMs: refinements.sort((a,b) => a-b)[2]}));
      if (process.argv.includes("--motion")) {
        await page.goto(target(true));
        await page.locator(".bm-search input").press("Escape");
        await page.locator("dialog.bm-dialog[open]").waitFor();
        await page.locator(".bm-viewport .bm-link").first().waitFor({state:"attached"});
        if (require(path.join(root,"manifest.json")).version_name?.includes("Blood WASM")) {
          const backend = baseline ? "typescript" : all ? "blood-all" : "blood-columns";
          await page.waitForFunction(expected => document.documentElement.dataset.bloodMap === expected, backend);
          console.log(JSON.stringify({geometryBackend:backend}));
        }
        const stats = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics
          .map(m => [m.name, m.value]));
        const motion = async () => page.evaluate(async () => {
          const dialog = document.querySelector(".bm-dialog");
          const frame = dialog.querySelector(".bm-viewport");
          const next = () => new Promise(done => requestAnimationFrame(done));
          const times = [];
          let mutations = 0;
          const observer = new MutationObserver(records => { mutations += records.length; });
          observer.observe(dialog, {attributes:true, attributeFilter:["style"]});
          let previous = await next();
          for (let i=0; i<90; i++) {
            frame.scrollTop = 500 + 180 * i;
            // Bursts exercise the backdrop independently of platform pointer coalescing.
            for (let j=0; j<16; j++) dialog.dispatchEvent(new PointerEvent("pointermove", {
              bubbles:true, pointerType:"mouse", clientX:200 + i + j, clientY:320 + j,
            }));
            const now = await next();
            times.push(now - previous);
            previous = now;
          }
          await next();
          observer.disconnect();
          times.sort((a,b) => a-b);
          const rows = Array.from(frame.querySelectorAll(".bm-link"), el => el.dataset.bookmarkId);
          const elapsedMs = times.reduce((sum, value) => sum + value, 0);
          return { mutations, fps:+(1000 * times.length / elapsedMs).toFixed(2),
            p50Ms:+times[44].toFixed(2), p95Ms:+times[85].toFixed(2), rows:rows.length, first:rows[0], last:rows.at(-1),
            x:dialog.style.getPropertyValue("--bm-background-x"), scroll:frame.scrollTop };
        });
        await motion();
        const runs = [];
        for (let i=0; i<5; i++) {
          const before = await stats();
          const result = await motion();
          const after = await stats();
          assert.ok(result.rows > 0 && result.rows < 100 && result.scroll > 15000 && result.x);
          runs.push({...result, scriptMs:Math.round(1000*(after.ScriptDuration-before.ScriptDuration)),
            layoutMs:Math.round(1000*(after.LayoutDuration-before.LayoutDuration))});
        }
        // Compare logical positions and wire geometry outside the timed work.
        const geometry = await page.locator(".bm-viewport").evaluate(frame => ({
          rows:Array.from(frame.querySelectorAll(".bm-point"), row => [
            row.querySelector("[data-bookmark-id]")?.dataset.bookmarkId,
            row.style.left, row.style.top, row.style.width, row.style.height,
          ]),
          wires:Array.from(frame.querySelectorAll(".bm-wires path"), path => path.getAttribute("d")),
          y:document.querySelector(".bm-dialog").style.getPropertyValue("--bm-background-y"),
        }));
        assert.ok(geometry.rows.length && geometry.wires.length && geometry.y);
        const geometryHash = require("node:crypto").createHash("sha256").update(JSON.stringify(geometry)).digest("hex");
        // Sample the live map after timing (not total browser memory; excludes WASM linear memory).
        await cdp.send("HeapProfiler.collectGarbage");
        const live = await stats();
        console.log(JSON.stringify({motion:runs,geometryHash,mapHeapKiB:Math.round(live.JSHeapUsedSize/1024),mapNodes:live.Nodes}));
      }
    }
    if (process.argv.includes("--reader")) {
      await page.evaluate(() => chrome.storage.local.set({"superBookmarkMap/openOnNewTab":true}));
      await page.route("https://api.github.com/**", route =>
        route.request().url().includes("/trees/")
          ? route.fulfill({json:{tree:[{path:"chapter.md", type:"blob", sha:"a".repeat(40)}]}})
          : route.fulfill({body:"# Local chapter"}));
      await page.reload();
      await page.locator(".bm-search input").press("Escape");
      await page.locator(".bm-library-trigger button:last-child").click();
      await page.locator(".gh-shelf .gh-add").click();
      await page.locator('.gh-shelf input[placeholder="owner/repository"]').fill("example/book");
      await page.locator(".gh-buttons .ui-button-secondary").click();
      await page.locator('.bm-link[data-bookmark-id="repo/chapter.md"]').click();
      await page.locator(".gh-reader article h1").waitFor();
      assert.equal(await page.locator(".gh-reader article h1").textContent(), "Local chapter");
      assert.equal(readerLoads, 1);
      console.log("PASS reader loaded once on demand");
    }
    if (process.argv.includes("--tabs")) {
      await page.evaluate(() => chrome.storage.local.set({"superBookmarkMap/openOnNewTab":false}));
      const pages = [page];
      await page.reload();
      await page.locator(".Dashboard").waitFor();
      for (let i = 1; i < 10; ++i) {
        const [next] = await Promise.all([
          context.waitForEvent("page"),
          page.evaluate(async url => {
            const {windowId} = await chrome.tabs.getCurrent();
            await chrome.tabs.create({windowId, url, active:false});
          }, url),
        ]);
        await next.locator(".Dashboard").waitFor();
        pages.push(next);
      }
      await page.bringToFront();
      const sample = async tab => {
        const session = await context.newCDPSession(tab);
        try {
          // Playwright emulates focus in every page unless explicitly disabled.
          await session.send("Emulation.setFocusEmulationEnabled", {enabled:false});
          await session.send("Performance.enable");
          const read = async () => Object.fromEntries((await session.send("Performance.getMetrics")).metrics
            .map(m => [m.name, m.value]));
          const before = await read();
          await new Promise(resolve => setTimeout(resolve, 3000));
          const after = await read();
          return { hidden: await tab.evaluate(() => document.hidden),
            nodes: await tab.evaluate(() => document.getElementsByTagName("*").length),
            scriptMs: Math.round((after.ScriptDuration - before.ScriptDuration) * 1000) };
        } finally { await session.detach(); }
      };
      // Renderer heaps may be shared, so don't sum per-target heap sizes.
      console.log(JSON.stringify({ tabs: await Promise.all(pages.map(sample)), requestOrigins: [...requests] }));
    }
    if (errors.length) {
      console.error(errors);
      process.exitCode = 1;
    }
  } finally {
    await context?.close();
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
measure().catch(error => { console.error(error); process.exitCode = 1; });
