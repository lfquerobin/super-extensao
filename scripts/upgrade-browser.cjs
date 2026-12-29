const fs = require("node:fs");
const path = require("node:path");
const {setTimeout: delay} = require("node:timers/promises");

// Only a timeout from the Playwright launch call can request a fresh process.
const launchTimeoutExit = 75;
class LaunchTimeout extends Error {}

function profileLocks(profile) {
  // POSIX Chromium uses symlinks, including a deliberately dangling lock.
  // existsSync follows links and would miss it. Never remove a live lock.
  return ["SingletonLock", "SingletonSocket", "SingletonCookie"].filter(name =>
    fs.lstatSync(path.join(profile, name), {throwIfNoEntry:false}));
}

async function waitForRelease(profile, timeout=5000) {
  const start = performance.now();
  for (;;) {
    const locks = profileLocks(profile);
    if (!locks.length) return;
    if (performance.now() - start >= timeout)
      throw new Error("Chromium profile still locked: " + locks.join(", "));
    await delay(50);
  }
}

async function launchBrowser({chromium, errors}, profile, options, version) {
  const start = performance.now();
  console.log("[upgrade] launch", version, "profile", profile);
  try {
    const context = await chromium.launchPersistentContext(profile, {...options, timeout:30000});
    console.log("[upgrade] ready", version, Math.round(performance.now()-start), "ms");
    return context;
  } catch (error) {
    console.error("[upgrade] launch failed", version, Math.round(performance.now()-start),
      "ms, locks", profileLocks(profile));
    if (error instanceof errors.TimeoutError)
      throw new LaunchTimeout("Chromium launch timed out for " + version, {cause:error});
    throw error;
  }
}

function runAttempts(run, warn=console.warn) {
  for (let attempt=1; attempt<=2; attempt++) {
    const result = run(attempt);
    if (result.error) throw result.error;
    if (result.signal) throw new Error("Upgrade test terminated by " + result.signal);
    if (result.status === 0) return 0;
    if (result.status !== launchTimeoutExit || attempt === 2) return 1;
    warn("::warning::Timeout ao iniciar o Chromium. Repetindo o teste de atualização em um perfil novo (2/2).");
  }
}

module.exports = {launchBrowser, waitForRelease, runAttempts, LaunchTimeout, launchTimeoutExit};
