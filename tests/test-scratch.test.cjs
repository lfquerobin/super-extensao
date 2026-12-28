const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withScratch } = require("../scripts/run-tests.cjs");

test("scratch cleanup isolates concurrent runs and preserves reports on failure", () => {
  let parent;
  withScratch(root => {
    parent = root;
    const report = path.join(root, "summary.json");
    fs.writeFileSync(report, "{}");
    withScratch((first, env) => {
      assert.equal(env.TMP, first);
      assert.equal(env.TEMP, first);
      assert.equal(env.TMPDIR, first);
      const live = path.join(first, "active");
      fs.writeFileSync(live, "ok");
      assert.throws(() => withScratch(second => {
        assert.notEqual(first, second);
        fs.writeFileSync(path.join(second, "sample.jsonl"), "sample");
        throw new Error("test failed");
      }, root), /test failed/);
      assert.equal(fs.readFileSync(live, "utf8"), "ok");
    }, root);
    assert.deepEqual(fs.readdirSync(root), ["summary.json"]);
    assert.equal(withScratch(() => 1, root), 1);
    assert.deepEqual(fs.readdirSync(root), ["summary.json"]);
  });
  assert.equal(fs.existsSync(parent), false);
});
