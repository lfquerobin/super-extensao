const {test}=require("node:test"),assert=require("node:assert/strict");
const {compareTrees}=require("../sync/engine/tree.cjs");
const {compareTrees:reference}=require("./helpers/sync-inventory-baseline.cjs");
const {fixture}=require("./helpers/sync-inventory-fixtures.cjs");
const folder=(title,children)=>({kind:"folder",title,children});
const leaf=(title,url)=>({kind:"bookmark",title,url});
function verify(l,r){
  const before=JSON.stringify([l,r]),expected=reference(l,r);
  assert.deepEqual(compareTrees(l,r),expected);
  assert.deepEqual(compareTrees(r,l),{
    common:expected.common,localOnly:expected.remoteOnly,remoteOnly:expected.localOnly,
    localTotal:expected.remoteTotal,remoteTotal:expected.localTotal,
  });
  assert.equal(JSON.stringify([l,r]),before);
}
test("Inventory preserves duplicate multiplicity, paths, Unicode, empty trees and totals",()=>{
  const a=folder("",[leaf("a","https://example.invalid/"),leaf("a","https://example.invalid/"),
    folder("a/b",[leaf("c","https://example.invalid/")]),leaf("\ud800","https://example.invalid/"),
    folder("東京",[]),folder("東京",[])]);
  const b=folder("",[folder("a",[folder("b",[leaf("c","https://example.invalid/")])]),
    leaf("a","https://example.invalid/"),folder("東京",[]),leaf("\ud800","https://example.invalid/")]);
  assert.deepEqual(compareTrees(a,b),{common:3,localOnly:4,remoteOnly:3,localTotal:7,remoteTotal:6});
  verify(a,b);verify(a,a);verify(folder("",[]),folder("",[]));verify(a,folder("",[]));
});
test("Inventory matches main reference across representative trees up to 50k links",()=>{
  for(const n of [1000,10000,50000])for(const kind of ["duplicates","unique","nested"])verify(...fixture(kind,n));
});
test("Inventory matches main reference on 250 deterministic random trees and depth 100",()=>{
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
