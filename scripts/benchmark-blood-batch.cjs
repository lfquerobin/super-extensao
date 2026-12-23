// CI: real Helium renderer, same build and workloads for both paths. Separate
// CPU kernels from end-to-end extension UI (paint + React + browser bridge).
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const assert=require("node:assert/strict"), ts=require("typescript");
const {stage}=require("./installed-files.cjs");
const root=path.resolve(__dirname,"..");
const median=xs=>{const s=xs.slice().sort((a,b)=>a-b);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
const round=n=>+n.toFixed(3);
function paired(pairs){
  const percent=pairs.map(([a,b])=>(a-b)/Math.max(a,0.001)*100);
  return {beforeMs:round(median(pairs.map(p=>p[0]))),afterMs:round(median(pairs.map(p=>p[1]))),
    pairedImprovementPct:round(median(percent)),wins:percent.filter(n=>n>0).length,samples:pairs.length};
}
function harness(){
  const folder="newtab/src/plugins/widgets/bookmarkMap/";
  const source=(name,transpile=false)=>{
    const contents=fs.readFileSync(path.join(root,name),"utf8");
    return transpile?ts.transpileModule(contents,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText:contents;
  };
  const files={
    batch:source(folder+"bloodBatch.ts",true),layout:source(folder+"mapLayout.ts",true),
    tree:source("sync/engine/tree.cjs"),"./blood-inventory.cjs":source("sync/engine/blood-inventory.cjs"),
    // XML parser is not invoked by the canonical inventory comparison.
    "fast-xml-parser":"module.exports={};",
  };
  const wasm=Array.from(fs.readFileSync(path.join(root,"newtab/blood-map.wasm")));
  return `(()=>{const files={${Object.entries(files).map(([k,v])=>JSON.stringify(k)+":function(module,exports,require){\n"+v+"\n}").join(",")}};
  const cache={}; function load(key){if(cache[key])return cache[key].exports; const m=cache[key]={exports:{}};files[key](m,m.exports,load);return m.exports;}
  globalThis.bloodHarness={batch:load("batch"),layout:load("layout"),tree:load("tree"),inventory:load("./blood-inventory.cjs"),wasm:new WebAssembly.Module(Uint8Array.from(${JSON.stringify(wasm)}))};})();`;
}
// Run actual adapter code in the real renderer, with no Node timing in the
// measured functions. Each pair is interleaved AB/BA, with untimed warmup.
function kernelRun(n) {
  const {batch,layout,tree,inventory,wasm}=globalThis.bloodHarness;
  const equal=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error("Parity failure: "+label);};
  const rows=Array.from({length:n},(_,i)=>`example ${i} ${["東京 漫画","ação música","a/b","news site","💖 books"][i%5]} https://example.invalid/${i}`);
  const queries=["e","ex","example","example 8","example 89","example 89 2","東京","漫画","acao","ação","💖","notfound","example","example 1","example 12","example 123","e","news site","a/b","https://example.invalid/12"];
  function jsFilter(){
    let prev="",matches;
    const all=rows.map((text,i)=>({i,text}));
    return value=>{
      if(matches&&prev===value)return matches.map(x=>x.i);
      const from=matches&&value.startsWith(prev)?matches:all;
      const terms=value.split(/\s+/);
      matches=terms.length===1?from.filter(e=>e.text.includes(value)):from.filter(e=>terms.every(t=>e.text.includes(t)));
      prev=value; return matches.map(x=>x.i);
    };
  }
  const coldJs=()=>jsFilter(),coldBlood=()=>{const idx=batch.createBloodSearch(wasm,rows);return q=>idx.filter(q);};
  const scan=filter=>queries.map(q=>filter(q));
  equal(scan(coldJs()),scan(coldBlood()),"search");
  const folders=Array.from({length:8},(_,i)=>({id:"f"+i,title:"folder "+i,children:Array.from({length:Math.ceil(n/8)},(_,j)=>({id:`${i}:${j}`,title:"item",url:"https://example.invalid/"+j}))}));
  const scene=layout.mapLayout({id:"r",title:"root",children:folders},{width:1200,height:800,centerY:400.25},100,()=>80,new Set(folders.map(f=>f.id)));
  const retained=new Set(scene.wires.slice(1).map(w=>w.children.at(-1)));
  const windows=(mode)=>{
    layout.installBloodMapGeometry(wasm,mode);
    let checksum=0;
    for(let i=0;i<240;i++){
      const low=(i*137)%Math.max(1,scene.bounds.bottom-scene.bounds.top)+scene.bounds.top;
      for(const subset of [scene.wires,scene.wires.slice(1,2)]){
        const cols=layout.columnWindows(subset,low,low+720,retained);
        checksum+=cols.reduce((s,c)=>s+c.length+(c[0]?.y||0),0);
      }
    }
    return checksum;
  };
  equal(windows("columns"),windows("batch"),"geometry");
  const leaf=i=>({kind:"bookmark",title:"title "+i%31,url:"https://test.invalid/"+i%127});
  const make=(shift,total)=>({kind:"folder",title:"",children:Array.from({length:10},(_,j)=>({kind:"folder",title:"folder/"+j,children:Array.from({length:Math.floor(total/10)},(_,i)=>leaf(i+j*123+shift))}))});
  const left=make(0,n),right=make(7,Math.floor(n*.95));
  const syncJs=()=>tree.compareTrees(left,right);
  const syncBlood=()=>inventory.inventory(wasm,left,right,tree.visitInventory);
  equal(syncJs(),syncBlood(),"inventory");
  const time=f=>{const start=performance.now();const result=f();return {ms:performance.now()-start,result};};
  const stats={searchCold:[],searchWarm:[],geometry:[],syncInventory:[]};
  for(let block=0;block<6;block++){
    const values={};
    for(const mode of block%2?[1,0]:[0,1]){
      const cold=mode?coldBlood:coldJs;
      const built=time(()=>scan(cold()));
      const filter=cold(); scan(filter);
      const warm=time(()=>scan(filter));
      const geometry=time(()=>windows(mode?"batch":"columns"));
      const sync=time(mode?syncBlood:syncJs);
      values[mode]={searchCold:built.ms,searchWarm:warm.ms,geometry:geometry.ms,syncInventory:sync.ms,
        signature:[built.result.map(r=>r.length),warm.result.map(r=>r.length),geometry.result,sync.result]};
    }
    equal(values[0].signature,values[1].signature,"timed work");
    for(const key of Object.keys(stats))stats[key].push([values[0][key],values[1][key]]);
  }
  return stats;
}
async function browserRun(){
  const {chromium}=require("playwright");
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"super-blood-batch-"));
  let context;
  try {
    const extension=path.join(temp,"extension");
    stage(root,extension);
    context=await chromium.launchPersistentContext(path.join(temp,"profile"),{executablePath:process.env.CHROMIUM_PATH,
      headless:true,ignoreDefaultArgs:["--disable-extensions"],args:["--host-resolver-rules=MAP * ~NOTFOUND","--load-extension="+extension]});
    const worker=context.serviceWorkers()[0]||await context.waitForEvent("serviceworker");
    await worker.evaluate(()=>SuperModuleHost.ready);
    const base=new URL("/newtab/index.html",worker.url()).href;
    const page=await context.newPage();
    const errors=[];context.on("weberror",e=>errors.push(e.error().message));
    await page.goto("about:blank");
    await page.addScriptTag({content:harness()});
    const results={browser:context.browser()?.version(),platform:process.platform,kernels:{},ui:{}};
    for(const n of [1000,10000,50000]){
      const raw=await page.evaluate(kernelRun,n);
      results.kernels[n]=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,{...paired(v),raw:v}]));
      console.log(JSON.stringify({size:n,kernels:results.kernels[n]}));
    }
    await worker.evaluate(()=>chrome.storage.local.set({"superBookmarkMap/openOnNewTab":true}));
    await page.addInitScript(()=>{
      const size=Number(new URLSearchParams(location.search).get("size"));
      if(!size||!globalThis.chrome?.bookmarks)return;
      chrome.bookmarks.getTree=callback=>{
        const tree=[{id:"0",title:"",children:[{id:"2",parentId:"0",folderType:"bookmarks-bar",title:"Folder",children:Array.from({length:size},(_,i)=>({id:String(i+3),parentId:"2",title:"Example "+i,url:"https://example.invalid/"+i}))}]}];
        if(callback)queueMicrotask(()=>callback(tree));else return Promise.resolve(tree);
      };
    });
    const cdp=await context.newCDPSession(page);await cdp.send("Performance.enable");
    const metrics=async()=>Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(m=>[m.name,m.value]));
    for(const n of [1000,10000,50000]){
      const pairs=[], hashes=[];
      for(let block=0;block<2;block++){
        const records={};
        for(const mode of block?[1,0]:[0,1]){
          await page.goto(base+`?size=${n}&blood=${mode?"batch":"columns"}&bloodSearch=${mode?"on":"off"}`);
          await page.waitForFunction(expected=>document.documentElement.dataset.bloodMap===expected,mode?"blood-batch":"blood-columns");
          if(mode)await page.waitForFunction(()=>document.documentElement.dataset.bloodSearch==="ready");
          const input=page.locator(".bm-search input");await input.waitFor();
          const before=await metrics();
          const search=await input.evaluate(async el=>{
            const values=[];
            for(const text of ["example","example 8","example 89","no-such-bookmark","example 12"]){
              const start=performance.now();
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,text);
              el.dispatchEvent(new Event("input",{bubbles:true}));
              await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
              const rows=[...document.querySelectorAll(".bm-search [role=option]")];
              values.push({ms:performance.now()-start,total:Number(rows[0]?.getAttribute("aria-setsize"))||rows.length,labels:rows.map(r=>r.textContent)});
            }
            return values;
          });
          if(mode)assert.equal(await page.locator("html").getAttribute("data-blood-search"),"active");
          assert.equal(search[0].total,n+1);
          const after=await metrics();
          await input.press("Escape");
          const frame=page.locator(".bm-viewport");await frame.waitFor();
          const startMotion=await metrics();
          const motion=await frame.evaluate(async el=>{
            const dialog=el.closest(".bm-dialog"), times=[];
            const raf=()=>new Promise(done=>requestAnimationFrame(done));
            let previous=await raf();
            for(let i=0;i<45;i++){
              el.scrollTop=500+180*i;
              for(let j=0;j<8;j++)dialog.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"mouse",clientX:200+i+j,clientY:320+j}));
              const now=await raf();times.push(now-previous);previous=now;
            }
            await raf();
            const geometry={rows:[...el.querySelectorAll(".bm-point")].map(row=>[row.querySelector("[data-bookmark-id]")?.dataset.bookmarkId,row.style.left,row.style.top,row.style.width,row.style.height]),
              paths:[...el.querySelectorAll(".bm-wires path")].map(p=>p.getAttribute("d")),scroll:el.scrollTop};
            return {frames:times,geometry};
          });
          const endMotion=await metrics();
          assert.ok(motion.geometry.rows.length&&motion.geometry.paths.length);
          const {createHash}=require("node:crypto");
          const signature=createHash("sha256").update(JSON.stringify({search:search.map(({total,labels})=>({total,labels})),geometry:motion.geometry})).digest("hex");
          records[mode]={signature,searchMs:search.reduce((s,r)=>s+r.ms,0),searchScriptMs:(after.ScriptDuration-before.ScriptDuration)*1000,
            motionScriptMs:(endMotion.ScriptDuration-startMotion.ScriptDuration)*1000,frameP95Ms:motion.frames.slice().sort((a,b)=>a-b)[42],
            fps:1000*motion.frames.length/motion.frames.reduce((s,r)=>s+r,0)};
        }
        assert.equal(records[0].signature,records[1].signature,"UI search, geometry or wire path differs");
        hashes.push(records[0].signature);pairs.push([records[0],records[1]]);
      }
      results.ui[n]={hashes,raw:pairs,...Object.fromEntries(["searchMs","searchScriptMs","motionScriptMs","frameP95Ms"].map(k=>[k,paired(pairs.map(p=>p.map(r=>r[k])))]))};
      console.log(JSON.stringify({size:n,ui:results.ui[n]}));
    }
    assert.deepEqual(errors,[]);
    fs.mkdirSync(path.join(root,"work"),{recursive:true});fs.writeFileSync(path.join(root,"work/blood-batch-summary.json"),JSON.stringify(results,null,2));
    console.log("BLOOD_BATCH_RESULT "+JSON.stringify(results));
  }finally{await context?.close();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
}
if(require.main===module){
  if(process.argv.includes("--node")){
    // Preliminary Node V8 run uses exactly the same harness. Not browser evidence.
    eval(harness());for(const n of [1000,10000,50000])console.log(JSON.stringify({size:n,preliminaryNode:Object.fromEntries(Object.entries(kernelRun(n)).map(([k,v])=>[k,paired(v)]))}));
  }else browserRun().catch(e=>{console.error(e);process.exitCode=1});
}
module.exports={harness,kernelRun,paired};
