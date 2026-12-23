// Balanced six-block crossover on a single runner per OS. Every measurement uses
// a fresh browser/profile and the same build; only the WASM mode changes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");

const orders = [
  ["typescript","blood-columns","blood-all"], ["blood-columns","blood-all","typescript"],
  ["blood-all","typescript","blood-columns"], ["blood-all","blood-columns","typescript"],
  ["typescript","blood-all","blood-columns"], ["blood-columns","typescript","blood-all"],
];
const metrics = ["scriptMs","layoutMs","p95Ms","p50Ms","fps","mapHeapKiB","searchMs","refineMs"];
const median = values => {
  assert.ok(values.length && values.every(Number.isFinite), "Missing metric");
  const s = values.slice().sort((a,b) => a-b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid-1]+s[mid])/2;
};
const round = x => +x.toFixed(3);

function parseLog(mode, stdout) {
  const json = stdout.trim().split(/\r?\n/).filter(line => line.startsWith("{")).map(line => JSON.parse(line));
  const start = json.find(row => row.version);
  const search = json.find(row => row.medianSearchMs !== undefined);
  const geometry = json.find(row => row.geometryBackend);
  const moved = json.find(row => row.motion);
  assert.equal(geometry?.geometryBackend, mode, "Incorrect geometry backend");
  assert.equal(moved?.motion.length, 5, "Incomplete motion workload");
  assert.equal(start.errors.length, 0);
  assert.ok(moved.geometryHash);
  const stable = moved.motion.map(({rows,first,last,x,scroll,mutations}) => ({rows,first,last,x,scroll,mutations}));
  assert.ok(stable.every(row => JSON.stringify(row) === JSON.stringify(stable[0])), "Geometry changed within run");
  const summary = Object.fromEntries(["scriptMs","layoutMs","p95Ms","p50Ms","fps"].map(key => [key, median(moved.motion.map(row => row[key]))]));
  return {mode,browser:start.browser,version:start.version,geometryHash:moved.geometryHash,stable:stable[0],
    ...summary,mapHeapKiB:moved.mapHeapKiB, mapNodes:moved.mapNodes,searchMs:search.medianSearchMs,refineMs:search.medianRefineMs};
}
function summarize(blocks) {
  assert.equal(blocks.length, orders.length);
  const result = {};
  const reference=blocks[0].find(r=>r.mode==="typescript");
  for(const mode of orders[0]){
    const rows=blocks.map(b=>b.find(r=>r.mode===mode));
    for(const row of rows){
      assert.equal(row.geometryHash,reference.geometryHash,"Rendered geometry differs");
      assert.deepEqual(row.stable,reference.stable,"Different scroll or visible rows");
      assert.equal(row.browser,reference.browser);
      assert.equal(row.version,reference.version);
    }
    const measurements={};
    for(const key of metrics){
      const values=rows.map(row=>row[key]);
      const percentage=blocks.map((b,i)=>{
        const baseline=b.find(r=>r.mode==="typescript")[key];
        assert.ok(baseline>0,"Nonpositive baseline");
        return (key==="fps" ? values[i]-baseline : baseline-values[i])/baseline*100;
      });
      measurements[key]={median:round(median(values)),min:round(Math.min(...values)),max:round(Math.max(...values)),
        pairedMedianImprovementPct:round(median(percentage)),improvedBlocks:percentage.filter(v=>v>0).length,tiedBlocks:percentage.filter(v=>v===0).length};
    }
    result[mode]=measurements;
  }
  return {platform:process.platform,browser:reference.browser,version:reference.version,geometryHash:reference.geometryHash,
    blocks:orders.length,motionSamplesPerMode:orders.length*5,results:result,raw:blocks};
}

function run() {
  const out=path.resolve(__dirname,"../work");
  fs.mkdirSync(out,{recursive:true});
  const blocks=[];
  for(let block=0;block<orders.length;block++){
    const rows=[];
    for(const mode of orders[block]){
      const env={...process.env};
      delete env.BLOOD_MAP_OFF; delete env.BLOOD_MAP_MODE;
      if(mode==="typescript") env.BLOOD_MAP_OFF="1";
      if(mode==="blood-all") env.BLOOD_MAP_MODE="all";
      console.log("BLOOD_RUN_START",JSON.stringify({block:block+1,mode}));
      const run=spawnSync(process.execPath,[path.join(__dirname,"measure-newtab.cjs"),"--map","--motion"],
        {cwd:path.resolve(__dirname,".."),env,encoding:"utf8",timeout:180000,maxBuffer:10*1024*1024});
      const stdout=run.stdout||"";
      fs.writeFileSync(path.join(out,`blood-${block+1}-${mode}.jsonl`),stdout);
      if(run.stderr) console.error(run.stderr);
      assert.ifError(run.error);
      assert.equal(run.status,0,stdout);
      const row=parseLog(mode,stdout);
      console.log("BLOOD_RUN_RESULT",JSON.stringify({block:block+1,...row}));
      rows.push(row);
    }
    blocks.push(rows);
  }
  const report=summarize(blocks);
  fs.writeFileSync(path.join(out,"blood-summary.json"),JSON.stringify(report,null,2)+"\n");
  console.log("BLOOD_SUMMARY",JSON.stringify(report));
}
if(require.main===module) run();
module.exports={orders,parseLog,summarize};
