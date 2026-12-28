// Reuse one harness and one installed browser, isolating extension profiles.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {execFileSync, spawnSync} = require("node:child_process");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const baseline = "486ffbccb1ee9947a93c898ce058df494120f678";
function measure(dir) {
  const run = spawnSync(process.execPath, [path.join(__dirname,"measure-newtab.cjs"), "--map", "--motion"], {
    env:{...process.env, MEASURE_ROOT:dir}, encoding:"utf8", timeout:110000,
  });
  const output = run.stdout || "";
  console.log(output);
  if (run.stderr) console.error(run.stderr);
  if (run.error) throw run.error;
  assert.equal(run.status, 0);
  const data = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const {version, samples, warmMedianFcpMs} = data[0];
  const {motion, geometryHash, mapHeapKiB, mapNodes} = data.at(-1);
  const median = values => values.sort((a,b) => a-b)[Math.floor(values.length/2)];
  const summary = {version, warmMedianFcpMs, mapHeapKiB, mapNodes, heapKiB:median(samples.slice(1).map(s => s.heapKiB)),
    searchMs:data.find(row => row.medianSearchMs !== undefined).medianSearchMs,
    refineMs:data.find(row => row.medianRefineMs !== undefined).medianRefineMs};
  for (const key of ["fps","p95Ms","scriptMs","styleMs","layoutMs","taskMs","mutations"])
    summary[key] = median(motion.map(row => row[key]));
  console.log("MAP_METRICS", JSON.stringify(summary));
  // Broad ceilings for shared CI runners, using medians rather than a single frame.
  const limits = {warmMedianFcpMs: 500, heapKiB: 16384, mapHeapKiB: 32768, mapNodes: 2000,
    searchMs: 400, refineMs: 400, p95Ms: 250};
  for (const [metric, limit] of Object.entries(limits)) {
    const value = summary[metric];
    assert.ok(Number.isFinite(value) && value >= 0 && value <= limit,
      `Map performance: ${metric}=${value}, expected 0..${limit}`);
  }
  return {geometryHash, windows:motion.map(({first,last,rows,x,scroll}) => ({first,last,rows,x,scroll}))};
}
if (require("../manifest.json").version === "2.2.0") {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),"map-baseline-"));
  try {
    execFileSync("git",["archive","-o",path.join(temp,"base.tar"),baseline],{cwd:root});
    execFileSync("tar",["-xf","base.tar"],{cwd:temp});
    const before = measure(temp);
    const after = measure(root);
    assert.deepEqual(after,before);
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
} else measure(root);
