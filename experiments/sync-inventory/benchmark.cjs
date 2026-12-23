const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {compareTrees}=require("./baseline.cjs");
const {compareTreesOptimized,visitInventory}=require("./optimized.cjs");
const {inventory}=require("./blood-inventory.cjs");
const {fixture}=require("./fixtures.cjs");
const modes=["current","optimized","blood"];
const permutations=[
  ["current","optimized","blood"],["current","blood","optimized"],
  ["optimized","current","blood"],["optimized","blood","current"],
  ["blood","current","optimized"],["blood","optimized","current"],
];
const wasmBytes=Array.from(fs.readFileSync(path.join(__dirname,"inventory.wasm")));
function source(){
  // The real functions execute in the Helium renderer. No simulated browser,
  // mock timers, cross-process calls or fixture creation inside timed work.
  return `globalThis.syncInventory={compareTrees:${compareTrees.toString()},visitInventory:${visitInventory.toString()},compareTreesOptimized:${compareTreesOptimized.toString()},inventory:${inventory.toString()},fixture:${fixture.toString()}};`+
    "globalThis.syncInventoryBytes=Uint8Array.from("+JSON.stringify(wasmBytes)+");"+
    // Functions exported as object methods still need their lexical dependencies.
    "globalThis.visitInventory=globalThis.syncInventory.visitInventory;";
}
function runCase({kind,n}){
  const {compareTrees,compareTreesOptimized,inventory,fixture,visitInventory}=globalThis.syncInventory;
  const bytes=globalThis.syncInventoryBytes;
  const clock=()=>performance.now();
  const compileAt=clock(),module=new WebAssembly.Module(bytes),compileMs=clock()-compileAt;
  if(WebAssembly.Module.imports(module).length)throw Error("WASM must have no host imports");
  const [left,right]=fixture(kind,n);
  const methods={
    current:()=>compareTrees(left,right),
    optimized:()=>compareTreesOptimized(left,right),
    blood:()=>inventory(module,left,right,visitInventory),
  };
  const expected=JSON.stringify(methods.current());
  for(const f of Object.values(methods)){
    for(let i=0;i<2;i++)if(JSON.stringify(f())!==expected)throw Error("Warmup parity failure");
  }
  const orders=[
    ["current","optimized","blood"],["current","blood","optimized"],
    ["optimized","current","blood"],["optimized","blood","current"],
    ["blood","current","optimized"],["blood","optimized","current"],
  ];
  const loops=Math.max(1,Math.floor(8000/n)),raw=[];
  // All six orders repeated twice; same trees and same runner within each block.
  for(let i=0;i<12;i++){
    const order=orders[(i+Math.floor(i/6)*3)%orders.length],times={};
    for(const mode of order){
      const start=clock();let result;
      for(let j=0;j<loops;j++)result=methods[mode]();
      times[mode]=(clock()-start)/loops;
      if(JSON.stringify(result)!==expected)throw Error("Timed parity failure: "+mode);
    }
    raw.push({order,times});
  }
  return {kind,n,loops,compileMs,expected:JSON.parse(expected),raw};
}
const median=values=>{
  const sorted=values.slice().sort((a,b)=>a-b);
  return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const f=n=>+n.toFixed(4);
function summarize(raw){
  assert.equal(raw.length,12);
  assert.deepEqual(new Set(raw.map(r=>r.order.join(","))),new Set(permutations.map(r=>r.join(","))));
  return Object.fromEntries(modes.map(mode=>{
    const times=raw.map(r=>r.times[mode]);
    assert.ok(times.every(n=>Number.isFinite(n)&&n>=0));
    const deltas=raw.map(r=>(r.times.current-r.times[mode])/Math.max(.0001,r.times.current)*100);
    return [mode,{medianMs:f(median(times)),p95Ms:f(times.slice().sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]),
      pairedImprovementPct:f(median(deltas)),fasterThanCurrent:raw.filter(r=>r.times[mode]<r.times.current).length,
      fastest:raw.filter(r=>r.times[mode]===Math.min(...modes.map(m=>r.times[m]))).length}];
  }));
}
function aggregate(cases){
  // Every size and workload has equal weight. Normalize to the baseline per
  // case, then geometric mean; no case dominates just because it is large.
  return Object.fromEntries(modes.map(mode=>[mode,{
    normalizedTime:f(Math.exp(cases.reduce((sum,c)=>sum+Math.log(Math.max(.0001,c.summary[mode].medianMs)/Math.max(.0001,c.summary.current.medianMs)),0)/cases.length)),
    fastestCases:cases.filter(c=>c.summary[mode].medianMs===Math.min(...modes.map(m=>c.summary[m].medianMs))).length,
  }]));
}
async function main(){
  let browser;
  try{
    const node=process.argv.includes("--node");
    let page;
    if(node){eval(source());}
    else{
      assert.ok(process.env.CHROMIUM_PATH,"Set CHROMIUM_PATH to verified Helium");
      const {chromium}=require("playwright");
      browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--host-resolver-rules=MAP * ~NOTFOUND"]});
      page=await browser.newPage();
      await page.goto("about:blank");
      await page.addScriptTag({content:source()});
    }
    const cases=[];
    for(const n of [1000,10000,50000])for(const kind of ["duplicates","unique","nested"]){
      const result=node?runCase({kind,n}):await page.evaluate(runCase,{kind,n});
      const entry={...result,summary:summarize(result.raw)};
      cases.push(entry);
      console.log(JSON.stringify({kind,n,expected:result.expected,summary:entry.summary}));
    }
    const report={platform:process.platform,engine:node?"Node (preliminary only)":browser.version(),wasmBytes:wasmBytes.length,
      cases,aggregate:aggregate(cases)};
    if(!node){
      const work=path.resolve(__dirname,"../../work");fs.mkdirSync(work,{recursive:true});
      fs.writeFileSync(path.join(work,"sync-inventory-benchmark.json"),JSON.stringify(report,null,2));
    }
    console.log("SYNC_INVENTORY_RESULT "+JSON.stringify(report));
  }finally{await browser?.close();}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={source,runCase,summarize,aggregate};
