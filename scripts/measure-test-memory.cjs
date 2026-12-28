// Run the usual parallel suite with an optional list of test files.
// Each Node process writes only its own samples, including the test coordinator.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function monitor(directory) {
  const file = path.join(directory, process.pid + ".jsonl");
  const name = process.env.NODE_TEST_CONTEXT ? path.basename(process.argv[1]) : "coordinator";
  const write = rss => fs.appendFileSync(file, JSON.stringify({time: Date.now(), name, rss}) + "\n");
  const sample = () => write(process.memoryUsage.rss());
  sample();
  setInterval(sample, 100).unref();
  process.once("exit", () => {
    fs.appendFileSync(file, JSON.stringify({
      time: Date.now(), name, rss: 0, peak: process.resourceUsage().maxRSS * 1024,
    }) + "\n");
  });
}

function summarize(directory) {
  const samples = [];
  const peaks = [];
  for (const file of fs.readdirSync(directory)) {
    const rows = fs.readFileSync(path.join(directory, file), "utf8").trim().split("\n").map(JSON.parse);
    for (const row of rows) samples.push({...row, file});
    const last = rows.at(-1);
    peaks.push({name:last.name, peakMiB:last.peak ? Math.round(last.peak / 2 ** 20) : null});
  }
  // Sum simultaneous samples rather than adding unrelated lifetime peaks.
  const live = new Map();
  let total = 0, peak = 0;
  for (const row of samples.sort((a,b) => a.time - b.time)) {
    total += row.rss - (live.get(row.file) || 0);
    live.set(row.file, row.rss);
    peak = Math.max(peak, total);
  }
  return {
    sampledTotalMiB: Math.round(peak / 2 ** 20),
    incomplete: peaks.filter(row => row.peakMiB === null).map(row => row.name),
    processes: peaks.sort((a,b) => b.peakMiB - a.peakMiB),
  };
}

if (require.main === module) {
  const root = path.resolve(__dirname, "..");
  const work = path.join(root, "work");
  fs.mkdirSync(work, {recursive:true});
  const { withScratch } = require("./run-tests.cjs");
  const files = process.argv.slice(2);
  withScratch((temp, env) => {
    const samples = path.join(temp, "samples");
    fs.mkdirSync(samples);
    const run = spawnSync(process.execPath, ["--require", __filename, "--test", "--test-concurrency=2",
      ...(files.length ? files : ["tests/*.test.cjs"])], {
      cwd:root, stdio:"inherit", env:{...env, SUPER_TEST_RSS_DIR:samples},
    });
    if (run.error) throw run.error;
    const report = summarize(samples);
    const directory = fs.mkdtempSync(path.join(work, "test-memory-"));
    fs.writeFileSync(path.join(directory, "summary.json"), JSON.stringify(report, null, 2) + "\n");
    console.log("Memory report", directory, report.sampledTotalMiB, "MiB", report.processes.slice(0, 5));
    process.exitCode = run.status ?? 1;
  });
} else if (process.env.SUPER_TEST_RSS_DIR) {
  monitor(process.env.SUPER_TEST_RSS_DIR);
}
