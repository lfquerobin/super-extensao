const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {compareTrees}=require("./baseline.cjs");
const {compareTreesOptimized,visitInventory}=require("./optimized.cjs");
const {inventory}=require("./blood-inventory.cjs");
const {fixture}=require("./fixtures.cjs");
const bytes=fs.readFileSync(path.join(__dirname,"inventory.wasm")),wasm=new WebAssembly.Module(bytes);
function verify(l,r){
  const input=JSON.stringify([l,r]),expected=compareTrees(l,r);
  assert.deepEqual(compareTreesOptimized(l,r),expected);
  assert.deepEqual(inventory(wasm,l,r,visitInventory),expected);
  assert.equal(JSON.stringify([l,r]),input);
  const reverse=compareTrees(r,l);
  assert.deepEqual(reverse,{common:expected.common,localOnly:expected.remoteOnly,remoteOnly:expected.localOnly,
    localTotal:expected.remoteTotal,remoteTotal:expected.localTotal});
}
const folder=(title,children)=>({kind:"folder",title,children});
const leaf=(title,url)=>({kind:"bookmark",title,url});
test("Baseline matches exact main source; Blood has no imports",()=>{
  assert.equal(require("../../sync/engine/tree.cjs").compareTrees.toString(),compareTrees.toString());
  assert.equal(WebAssembly.Module.imports(wasm).length,0);
});
test("Empty trees, identical duplicate trees, irregular Unicode and path boundaries",()=>{
  const a=folder("",[leaf("a","https://example.invalid/"),leaf("a","https://example.invalid/"),
    folder("a/b",[leaf("c","https://example.invalid/")]),leaf("\ud800","https://example.invalid/"),
    folder("東京",[]),folder("東京",[])]);
  const b=folder("",[folder("a",[folder("b",[leaf("c","https://example.invalid/")])]),
    leaf("a","https://example.invalid/"),folder("東京",[]),leaf("\ud800","https://example.invalid/")]);
  const expected={common:3,localOnly:4,remoteOnly:3,localTotal:7,remoteTotal:6};
  assert.deepEqual(compareTrees(a,b),expected);
  verify(a,b);verify(a,a);verify(folder("",[]),folder("",[]));verify(a,folder("",[]));
});
test("Three realistic workloads, identical result at 1k, 10k and 50k",()=>{
  for(const n of [1000,10000,50000])for(const kind of ["duplicates","unique","nested"])verify(...fixture(kind,n));
});
test("Randomized trees, duplicate folder names, empty titles, nested paths and 100 levels",()=>{
  let seed=72403;
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  const titles=["a","a/b","b","a","",'"',"<>&","東京","💖","\ud800","e\u0301","é"];
  const gen=depth=>folder(titles[next(titles.length)],Array.from({length:next(6)},()=>{
    const title=titles[next(titles.length)];
    return depth>0&&next(3)===0?gen(depth-1):leaf(title,"https://example.invalid/"+next(8));
  }));
  for(let i=0;i<250;i++)verify(gen(6),gen(6));
  let l=folder("end",[leaf("a","https://example.invalid/")]),r=folder("end",[leaf("b","https://example.invalid/")]);
  for(let i=0;i<99;i++){l=folder("x"+i,[l]);r=folder("x"+i,[r]);}
  verify(l,r);
});
