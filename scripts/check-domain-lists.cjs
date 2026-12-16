const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");
const {resolve} = require("node:path");

function mock() {
  const db = {local:{"superModules:sync":false,"superModules:vpn":false},sync:{}};
  const listeners = new Set();
  function area(name) {
    return {
      async get(keys) {
        if (typeof keys==="string") keys=[keys];
        if (Array.isArray(keys)) return structuredClone(Object.fromEntries(keys.filter(k=>k in db[name]).map(k=>[k,db[name][k]])));
        return structuredClone(Object.fromEntries(Object.entries(keys).map(([k,v])=>[k,db[name][k] ?? v])));
      },
      async set(patch) {
        const changes = {};
        for (const [key,newValue] of Object.entries(structuredClone(patch))) {
          changes[key] = {newValue, oldValue:db[name][key]};
          db[name][key] = newValue;
        }
        for (const fn of listeners) fn(changes,name);
      }
    };
  }
  window.db = db;
  Object.assign(window.chrome ??= {},{storage:{local:area("local"),sync:area("sync"),
    onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}},
    tabs:{query:async()=>[{url:"https://demo.example"}]},runtime:{sendMessage:async()=>({ok:true})}});
}

async function sample(n) {
  const frame = () => new Promise(resolve=>requestAnimationFrame(resolve));
  const list = document.querySelector("#autoplayRules");
  const siteSettings = Object.fromEntries(Array.from({length:n},(_,i)=>["site"+String(i).padStart(5,"0")+".test","block"]));
  await chrome.storage.local.set({autoplay:{enabled:true,globalBehavior:"block",siteSettings}});
  await frame(); await frame();
  const results = [], tasks = [];
  const po = new PerformanceObserver(entries=>tasks.push(...entries.getEntries()));
  po.observe({entryTypes:["longtask"]});
  for (let i=0;i<6;i++) {
    const index = n/2, domain = Object.keys(siteSettings)[index];
    const select = list.children[index].querySelector("select");
    select.focus();
    const scroll = list.scrollTop, first = list.firstChild;
    let added=0, removed=0, writes=0, stored;
    const touched = new Set();
    const changed = changes => { if (changes.autoplay) { writes++; stored=performance.now(); } };
    chrome.storage.onChanged.addListener(changed);
    const mo = new MutationObserver(records=>{
      for (const m of records) {
        if (m.target===list) {
          added+=m.addedNodes.length;
          removed+=m.removedNodes.length;
        } else touched.add(m.target.closest?.("li"));
      }
    });
    mo.observe(list,{childList:true,attributes:true,subtree:true});
    const value = i%2 ? "block":"allow";
    select.value=value;
    const start=performance.now();
    select.dispatchEvent(new Event("change",{bubbles:true}));
    do {
      await frame();
      if (performance.now()-start>30000) throw Error("timeout");
    } while (db.local.autoplay.siteSettings[domain]!==value ||
      list.children[index]?.querySelector("select").value!==value || !stored);
    await frame();
    const end=performance.now();
    mo.disconnect();
    chrome.storage.onChanged.removeListener(changed);
    await frame();
    results.push({ms:Math.round(end-start),store:Math.round(stored-start),added,removed,writes,touched:touched.size,
      intact:list.firstChild===first,focus:document.activeElement===select,active:document.activeElement.tagName,
      scroll:list.scrollTop===scroll,long:tasks.filter(t=>t.startTime+t.duration>start&&t.startTime<end).map(t=>t.duration)});
  }
  po.disconnect();
  return results;
}

async function cycles(page) {
  const session=await page.context().newCDPSession(page);
  await session.send("Performance.enable");
  await page.evaluate(()=>chrome.storage.local.set({autoplay:{siteSettings:
    Object.fromEntries(Array.from({length:100},(_,i)=>["d"+i+".test","block"]))}}));
  for (const count of [0,20,40,60]) {
    if (count) await page.evaluate(async()=>{
      for (let i=0;i<20;i++) {
        for (const id of ["tab-tabs","tab-autoplay"]) {
          document.getElementById(id).click();
          await new Promise(resolve=>requestAnimationFrame(resolve));
        }
      }
    });
    await page.waitForTimeout(3500);
    await session.send("HeapProfiler.collectGarbage");
    const {metrics}=await session.send("Performance.getMetrics");
    console.log(count,metrics.filter(m=>["JSHeapUsedSize","Nodes","JSEventListeners"].includes(m.name)));
  }
}

(async()=>{
  const browser=await chromium.launch({...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:"msedge"}),headless:true,args:["--host-resolver-rules=MAP * ~NOTFOUND"]});
  try {
    console.log(browser.version());
    const page=await browser.newPage({viewport:{width:520,height:700}});
    page.on("pageerror",e=>console.error(e.message));
    await page.route(/^https?:/,r=>r.abort());
    await page.addInitScript(mock);
    await page.goto(pathToFileURL(resolve("popup.html")).href);
    await page.click("#tab-exceptions");
    await page.fill("#domainInput","invalid domain");
    await page.click("#domainForm [data-domain-add]");
    await page.waitForSelector("#error");
    assert.ok(await page.evaluate(() => {
      const main = document.querySelector("main").getBoundingClientRect();
      const input = document.querySelector("#domainInput").getBoundingClientRect();
      const error = document.querySelector("#error").getBoundingClientRect();
      return input.top >= main.top-1 && error.top >= input.bottom-1 && error.bottom <= main.bottom+1;
    }));
    console.log("PASS invalid domain feedback visible beside the input");
    await page.click("#tab-autoplay");
    await page.evaluate(()=>chrome.storage.local.set({autoplay:{enabled:true,globalBehavior:"block",
      siteSettings:{"a.test":"allow","b.test":"block","c.example":"block"}}}));
    await page.locator("#autoplaySearch").fill(".test");
    await page.locator("#autoplayFilter").selectOption("block");
    assert.deepEqual(await page.locator("#autoplayRules li > span").allTextContents(),["b.test"]);
    await page.locator("#autoplayFilter").selectOption("allow");
    assert.deepEqual(await page.locator("#autoplayRules li > span").allTextContents(),["a.test"]);
    await page.locator("#autoplaySearch").fill("");
    await page.locator("#autoplayFilter").selectOption("all");
    assert.equal(await page.locator("#autoplayRules li").count(),3);
    console.log("PASS permission and domain filters combine without removing rules");
    for (const n of [10,100,1000,5000]) {
      const rows=await page.evaluate(sample,n);
      console.log(n,JSON.stringify(rows));
      if (!process.argv.includes("--baseline"))
        assert.ok(rows.every(r=>r.intact && r.focus && r.scroll && !r.added && !r.removed && !r.touched && r.writes===1));
    }
    await cycles(page);
  } finally {await browser.close();}
})();
