const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// Each synchronous run owns only the directory it created, even on test failure.
function withScratch(run, parent = os.tmpdir()) {
  const directory = fs.mkdtempSync(path.join(path.resolve(parent), "super-tests-"));
  try {
    return run(directory, { ...process.env, TMPDIR: directory, TMP: directory, TEMP: directory });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

function runSuite(suite, args) {
  const root = path.resolve(__dirname, "..");
  const cwd = suite === "newtab" ? path.join(root, "newtab") : root;
  // Compiled tests need to resolve dependencies from newtab/node_modules.
  const parent = suite === "newtab" ? path.join(cwd, "dist") : os.tmpdir();
  if (suite === "newtab") fs.mkdirSync(parent, { recursive: true });
  return withScratch((directory, env) => {
    function node(argv) {
      const result = spawnSync(process.execPath, argv, { cwd, env, stdio: "inherit" });
      if (result.error) throw result.error;
      return result.status ?? 1;
    }
    if (suite === "newtab") {
      const tsc = require.resolve("typescript/bin/tsc", { paths: [cwd] });
      const status = node([tsc, "-p", "tsconfig.test.json", "--outDir", directory]);
      return status || node(["--test", "dist/" + path.basename(directory) + "/newtab/src/**/*.test.js", ...args]);
    }
    const pattern = suite === "audit" ? "tests/audit-*.cjs" : "tests/*.test.cjs";
    return node(["--test", "--test-concurrency=2", pattern, ...args]);
  }, parent);
}

if (require.main === module) process.exitCode = runSuite(process.argv[2], process.argv.slice(3));
module.exports = { withScratch };
