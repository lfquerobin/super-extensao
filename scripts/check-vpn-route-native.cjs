// Disposable extension. Real tab events and proxy controls, synthetic VPN state.
// Requests are fulfilled locally. No personal account or live endpoint is used.
const {chromium}=require("playwright");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"super-tab-route-"));
const extension=path.join(temp,"extension");
let context;
async function main(){
  fs.mkdirSync(extension);
  for(const file of ["vpn/engine/routing.js","vpn-indicator.js","icons/icon16.png","icons/icon32.png"]){
    const target=path.join(extension,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(path.join(root,file),target);
  }
  fs.writeFileSync(path.join(extension,"manifest.json"),JSON.stringify({
    name:"Active route validation",version:"1.0",manifest_version:3,action:{},
    permissions:["proxy","storage","tabs"],background:{service_worker:"worker.js"},
  }));
  fs.writeFileSync(path.join(extension,"popup.html"),"<!doctype html><title>Route check</title>");
  fs.writeFileSync(path.join(extension,"worker.js"),`
    globalThis.SuperPreferences={locale:{get:async()=>"pt-BR"}};
    importScripts("vpn/engine/routing.js","vpn-indicator.js");
    SuperVpnIndicator.attach(()=>({connected:true,bypassList:["direct.example.test"]}));
  `);
  context=await chromium.launchPersistentContext(path.join(temp,"profile"),{
    executablePath:process.env.CHROMIUM_PATH,headless:true,
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--host-resolver-rules=MAP * ~NOTFOUND","--load-extension="+extension,"--disable-extensions-except="+extension],
  });
  const worker=context.serviceWorkers()[0]||await context.waitForEvent("serviceworker");
  const popup=await context.newPage();
  await popup.goto(new URL("popup.html",worker.url()).href);
  const verdict=()=>popup.evaluate(()=>chrome.runtime.sendMessage({action:"vpn:activeRoute"}));
  await worker.evaluate(()=>chrome.proxy.settings.set({scope:"regular",value:{
    mode:"fixed_servers",rules:{singleProxy:{scheme:"http",host:"127.0.0.1",port:12345},bypassList:["direct.example.test"]},
  }}));
  assert.equal(await verdict(),"unavailable","internal page");
  const site=await context.newPage();
  await site.route("https://*.example.test/**",route=>route.fulfill({contentType:"text/html",body:"<title>Site</title>"}));
  await site.bringToFront();
  async function check(url,expected){
    await site.goto(url);
    await popup.waitForFunction(async target=>{
      const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
      return tab?.url===target && tab.status==="complete" && !tab.pendingUrl;
    },url,{polling:100});
    assert.equal(await verdict(),expected);
  }
  await check("https://routed.example.test/","protected");
  await check("https://direct.example.test/","direct");
  await worker.evaluate(()=>chrome.proxy.settings.clear({scope:"regular"}));
  assert.equal(await verdict(),"unavailable","lost proxy control");
  console.log("PASS active tab routed, bypassed, internal and lost proxy control");
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  await context?.close();
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:6,retryDelay:200});
});
