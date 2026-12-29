const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {runAttempts, launchTimeoutExit, launchBrowser, LaunchTimeout, waitForRelease} =
  require("../scripts/upgrade-browser.cjs");

function fixture(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "upgrade-lock-test-"));
  t.after(() => fs.rmSync(profile, {recursive:true, force:true}));
  return profile;
}

test("only the Playwright launch timeout is classified for retry", async t => {
  const profile = fixture(t);
  class TimeoutError extends Error {}
  for (const error of [new TimeoutError("launch"), new Error("Timeout"), new Error("crash")]) {
    const chromium = {async launchPersistentContext(dir, options) {
      assert.equal(dir, profile);
      assert.equal(options.timeout, 30000);
      throw error;
    }};
    await assert.rejects(launchBrowser({chromium, errors:{TimeoutError}}, profile, {}, "fixture"),
      actual => error instanceof TimeoutError
        ? actual instanceof LaunchTimeout && actual.cause === error
        : actual === error);
  }
});

test("one recovery at most, with a warning and a mandatory successful second run", () => {
  for (const [statuses, expected] of [
    [[0],0], [[1],1], [[launchTimeoutExit,0],0],
    [[launchTimeoutExit,launchTimeoutExit],1], [[launchTimeoutExit,1],1]
  ]) {
    const attempts = [], warnings = [];
    assert.equal(runAttempts(attempt => {
      attempts.push(attempt);
      return {status:statuses[attempt-1]};
    }, message => warnings.push(message)), expected);
    assert.deepEqual(attempts, statuses.map((_,i) => i+1));
    assert.equal(warnings.length, statuses.length-1);
  }
  assert.throws(() => runAttempts(() => ({signal:"SIGTERM"})), /SIGTERM/);
  assert.throws(() => runAttempts(() => ({error:Error("spawn failed")})), /spawn failed/);
});

test("profile release waits for lock removal and never deletes a lock", async t => {
  const profile = fixture(t);
  const lock = path.join(profile, "SingletonLock");
  if (process.platform === "win32") fs.writeFileSync(lock, "busy");
  else fs.symlinkSync("testhost-123", lock);
  await assert.rejects(waitForRelease(profile, 0), /SingletonLock/);
  assert.ok(fs.lstatSync(lock));
  const pending = waitForRelease(profile);
  fs.unlinkSync(lock);
  await pending;
});
