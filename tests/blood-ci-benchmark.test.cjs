const test=require("node:test"), assert=require("node:assert/strict");
const {orders,parseLog,summarize}=require("../scripts/benchmark-blood-ci.cjs");
const stable={rows:36,first:"382",last:"417",x:"-1.05%",scroll:16520,mutations:90};
const make=(mode,block)=>{
  const adjustment=mode==="typescript"?0:mode==="blood-columns"?-10:5;
  const scriptMs=100+block+adjustment;
  const json=[{version:"2.2.4",browser:"159",errors:[]},
    {medianSearchMs:40,medianRefineMs:30},{geometryBackend:mode},
    {motion:Array.from({length:5},()=>({...stable,scriptMs,layoutMs:50,p50Ms:16.7,p95Ms:33.4,fps:45})),
      geometryHash:"abc",mapHeapKiB:4000,mapNodes:200}];
  return parseLog(mode,json.map(x=>JSON.stringify(x)).join("\n"));
};
test("balanced crossover uses each mode twice in each position; reports paired effects",()=>{
  for(let i=0;i<3;i++)for(const mode of orders[0])assert.equal(orders.filter(order=>order[i]===mode).length,2);
  const blocks=orders.map((order,idx)=>order.map(mode=>make(mode,idx)));
  const report=summarize(blocks);
  assert.equal(report.motionSamplesPerMode,30);
  assert.equal(report.results["blood-columns"].scriptMs.improvedBlocks,6);
  assert.equal(report.results["blood-all"].scriptMs.improvedBlocks,0);
  assert.equal(report.results["blood-columns"].fps.tiedBlocks,6);
  assert.equal(report.results.typescript.scriptMs.median,102.5);
  blocks[5][1].geometryHash="wrong";
  assert.throws(()=>summarize(blocks),/geometry differs/);
});
test("parsing a mismatched backend or an incomplete run fails",()=>{
  assert.throws(()=>parseLog("blood-all",JSON.stringify({geometryBackend:"typescript"})),/Incorrect geometry backend/);
  assert.throws(()=>parseLog("typescript",JSON.stringify({geometryBackend:"typescript"})),/Incomplete motion workload/);
});
