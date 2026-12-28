// Only synthetic data, loopback origins and a disposable browser profile.
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const {chromium} = require("playwright");
const waitForBrowser = require("./wait-for-browser.cjs");
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"super-deep-cleanup-"));
const extension = path.join(temp,"extension");
const servers = [];
let context;
async function fixture() {
  const server = http.createServer((req,res)=>{
    const sw = req.url === "/sw.js";
    res.writeHead(200,{"Content-Type":sw ? "application/javascript" : "text/html","Cache-Control":"no-store"});
    res.end(sw ? "self.addEventListener('install',()=>self.skipWaiting());" : "<!doctype html><title>Storage fixture</title>");
  });
  servers.push(server);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return "http://127.0.0.1:"+server.address().port;
}
async function launch() {
  context = await chromium.launchPersistentContext(path.join(temp,"profile"),{
    executablePath:process.env.CHROMIUM_PATH, headless:true, ignoreDefaultArgs:["--disable-extensions"],
    args:["--disable-extensions-except="+extension,"--load-extension="+extension,"--no-proxy-server",
      "--host-resolver-rules=EXCLUDE 127.0.0.1, MAP * ~NOTFOUND"]
  });
  const worker = context.serviceWorkers().find(w=>w.url().startsWith("chrome-extension://")) ||
    await context.waitForEvent("serviceworker",w=>w.url().startsWith("chrome-extension://"));
  await worker.evaluate(()=>SuperModuleHost.ready);
  await waitForBrowser(worker,async()=>!!(await chrome.storage.local.get("installDate")).installDate);
  return worker;
}
async function seed() {
  localStorage.setItem("keep","unchanged");
  await new Promise((resolve,reject)=>{
    const open = indexedDB.open("probe",1);
    open.onupgradeneeded = ()=>open.result.createObjectStore("records").put("probe","key");
    open.onsuccess = ()=>{open.result.close();resolve();};
    open.onerror = ()=>reject(open.error);
  });
  const cache = await caches.open("offline");
  await cache.put("/probe.png",new Response(new Uint8Array([137,80,78,71])));
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle("probe.txt",{create:true});
  const writer = await file.createWritable();
  await writer.write("probe");
  await writer.close();
  await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
}
async function inspect() {
  const root = await navigator.storage.getDirectory();
  return {
    indexedDB:(await indexedDB.databases()).some(db=>db.name==="probe"),
    cacheStorage:!!await caches.match("/probe.png"),
    fileSystems:!(await root.keys().next()).done,
    serviceWorkers:(await navigator.serviceWorker.getRegistrations()).length>0,
    keep:localStorage.getItem("keep")
  };
}
async function closeLastWindow(worker) {
  const windows=await worker.evaluate(async()=> (await chrome.windows.getAll()).map(w=>w.id));
  assert.equal(windows.length,1);
  const closed = new Promise(resolve=>context.once("close",resolve));
  await worker.evaluate(id=>{void chrome.windows.remove(id);},windows[0]);
  await Promise.race([closed,waitForBrowser(worker,async()=>{
    const data=await chrome.storage.local.get(["cleanupReports","pendingSession"]);
    return !data.pendingSession && data.cleanupReports?.at(-1)?.trigger==="exit";
  },120000).catch(async error=>{
    if(!/closed|destroyed/i.test(error.message)) throw error;
  })]);
  await context.close();
}
async function measureOrigins(count,worker) {
  assert.ok([100,500,1000].includes(count));
  const sites=[];
  while(sites.length<count) sites.push(await fixture());
  assert.equal(new Set(sites).size,count);
  const pages=async()=>Promise.all(Array.from({length:25},()=>context.newPage()));
  let pool=await pages();
  await worker.evaluate(()=>chrome.storage.local.set({enabled:true}));
  const started=Date.now();
  async function run(revisit) {
    for(let index=0;index<count;index+=pool.length) {
      await Promise.all(pool.map(async(page,i)=>{
        const site=sites[index+i];
        await page.goto(site);
        if(!revisit) await page.evaluate(seed);
        const result=await page.evaluate(inspect);
        assert.deepEqual(result,{indexedDB:!revisit,cacheStorage:!revisit,fileSystems:!revisit,
          serviceWorkers:!revisit,keep:"unchanged"},site);
      }));
      await waitForBrowser(worker,async({seen,left})=>{
        const {cleanupProbeState:s}=await chrome.storage.local.get("cleanupProbeState");
        return s?.recent.length===seen && s.pending.length===left;
      },{seen:index+pool.length,left:revisit ? count-index-pool.length : 0});
    }
  }
  await run(false);
  const seeded=Date.now();
  await closeLastWindow(worker);
  worker=await launch();
  await waitForBrowser(worker,async n=>(await chrome.storage.local.get("cleanupProbeState")).cleanupProbeState?.pending.length===n,count,120000);
  const before=await worker.evaluate(async()=>({
    report:(await chrome.storage.local.get("cleanupReports")).cleanupReports.at(-1),
    queueBytes:await chrome.storage.local.getBytesInUse("cleanupProbeState")
  }));
  assert.equal(before.report.status,"completed");
  const deferred=before.report.items.filter(item=>item.deferred);
  assert.equal(deferred.length,4);
  assert.ok(deferred.every(item=>item.deferred===count && item.checked===0));
  const restarted=Date.now();
  pool=await pages();
  await run(true);
  const after=await worker.evaluate(async()=>(await chrome.storage.local.get("cleanupReports")).cleanupReports.at(-1));
  assert.equal(after.id,before.report.id);
  const checked=after.items.filter(item=>item.deferred);
  assert.equal(checked.length,4);
  assert.ok(checked.every(item=>item.revisited===count && !item.foundLater));
  console.log("ORIGIN_METRICS",JSON.stringify({count,trigger:after.trigger,queueBytes:before.queueBytes,
    seedMs:seeded-started,closeRestartMs:restarted-seeded,revisitMs:Date.now()-restarted,checks:count*4,residues:0}));
  await worker.evaluate(()=>chrome.storage.local.set({enabled:false}));
}
async function main() {
  require("./installed-files.cjs").stage(path.resolve(__dirname,".."),extension);
  const origins = [await fixture(),await fixture()];
  let worker = await launch();
  const settings = {
    enabled:false, clearHistory:false, clearIndexedDB:true, clearCacheStorage:true,
    clearServiceWorkers:true, clearFileSystems:true, clearReaderCache:true,
    excludedSites:[new URL(origins[1]).host], cleanupNotifications:false,
    "superModules:tabs":false, "superModules:vpn":false, "superModules:sync":false,
    "superModules:autoplay":false, "superModules:newtab":false
  };
  await worker.evaluate(settings=>chrome.storage.local.set(settings),settings);
  // Module flags are applied at worker startup. Isolate test navigation from
  // tab management before opening either fixture, just like the basic suite.
  await context.close();
  worker=await launch();
  assert.equal(await worker.evaluate(()=>SuperModuleHost.isEnabled("tabs")),false);
  const load=process.argv.find(arg=>arg.startsWith("--origins="));
  if(load) return measureOrigins(Number(load.split("=")[1]),worker);
  await worker.evaluate(async ()=>{
    await caches.open("bookmark-map-public-v1");
    await caches.open("keep-other-cache");
  });
  const open = async url=>{const page=await context.newPage();await page.goto(url);return page;};
  const full={indexedDB:true,cacheStorage:true,fileSystems:true,serviceWorkers:true,keep:"unchanged"};
  const empty={indexedDB:false,cacheStorage:false,fileSystems:false,serviceWorkers:false,keep:"unchanged"};
  const pages=[];
  for(const origin of origins) {
    const page=await open(origin);
    pages.push(page);
    await page.evaluate(seed);
    assert.deepEqual(await page.evaluate(inspect),full);
  }
  const panel=await open(new URL("/popup.html",worker.url()).href);
  await panel.locator("#tab-cleanup").click();
  await panel.locator("#clearNow").click();
  const dialog=panel.locator("dialog[open]");
  await dialog.waitFor();
  assert.equal(await dialog.locator("details").count(),4);
  await dialog.locator('[data-confirm="accept"]').click();
  await waitForBrowser(worker,async()=>!!(await chrome.storage.local.get("cleanupReports")).cleanupReports?.length);
  const report=await worker.evaluate(async()=> (await chrome.storage.local.get("cleanupReports")).cleanupReports.at(-1));
  console.log("DEEP_REPORT",JSON.stringify(report.items));
  assert.deepEqual(await pages[0].evaluate(inspect),empty);
  assert.deepEqual(await pages[1].evaluate(inspect),full);
  assert.equal(report.status,"completed");
  assert.equal(report.items.length,5);
  for (const item of report.items.filter(i=>i.type!=="readerCache")) {
    assert.equal(item.checked,1);
    assert.equal(item.remaining,0);
  }
  assert.deepEqual(await worker.evaluate(()=>caches.keys()),["keep-other-cache"]);
  await context.close();
  worker=await launch();
  const target=await open(origins[0]);
  assert.deepEqual(await target.evaluate(inspect),empty);
  assert.deepEqual(await (await open(origins[1])).evaluate(inspect),full);
  assert.deepEqual(await worker.evaluate(()=>caches.keys()),["keep-other-cache"]);
  console.log("PASS deep cleanup and protected origin before and after restart");
  // Exercise the actual last-window event, without sending clearNow or
  // calling a cleanup implementation directly. No page re-seeds on load.
  await target.evaluate(seed);
  assert.deepEqual(await target.evaluate(inspect),full);
  await worker.evaluate(async()=>{
    await caches.open("bookmark-map-public-v1");
    await chrome.storage.local.set({enabled:true,clearHistory:true});
  });
  await waitForBrowser(worker,async()=>{
    const data=await chrome.storage.local.get(["cleanupProbeState","pendingSession"]);
    return data.pendingSession && data.cleanupProbeState?.recent.length===1;
  });
  await closeLastWindow(worker);
  worker=await launch();
  await waitForBrowser(worker,async()=> (await chrome.storage.local.get("cleanupProbeState")).cleanupProbeState?.pending.length===1);
  const audit=()=>worker.evaluate(()=>chrome.storage.local.get(["cleanupProbeState","cleanupReports"]));
  const before=await audit();
  assert.doesNotMatch(JSON.stringify(before),/127\.0\.0\.1|probe\.png/);
  const automatic=before.cleanupReports.at(-1);
  assert.ok(["exit","startup"].includes(automatic.trigger));
  assert.equal(automatic.status,"completed");
  assert.equal(automatic.items.find(item=>item.type==="history").historyRemaining,false);
  assert.deepEqual(await worker.evaluate(()=>caches.keys()),["keep-other-cache"]);
  const deferred=automatic.items.filter(item=>item.deferred);
  assert.equal(deferred.length,4);
  assert.ok(deferred.every(item=>item.checked===0 && item.deferred===1));
  assert.deepEqual(await (await open(origins[1])).evaluate(inspect),full);
  assert.equal((await audit()).cleanupProbeState.pending.length,1);
  assert.deepEqual(await (await open(origins[0])).evaluate(inspect),empty);
  await waitForBrowser(worker,async()=> (await chrome.storage.local.get("cleanupProbeState")).cleanupProbeState?.pending.length===0);
  const after=await audit();
  assert.equal(after.cleanupReports.length,before.cleanupReports.length);
  const checked=after.cleanupReports.at(-1).items.filter(item=>item.deferred);
  assert.equal(checked.length,4);
  assert.ok(checked.every(item=>item.revisited===1 && !item.foundLater));
  console.log("PASS automatic last window",automatic.trigger,JSON.stringify(checked));
  await worker.evaluate(()=>chrome.storage.local.set({enabled:false}));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  await context?.close();
  for(const server of servers) server.close();
  if(path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith("super-deep-cleanup-"))
    fs.rmSync(temp,{recursive:true,force:true});
});
