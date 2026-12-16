// Use the latest non-prerelease build published for this runner, never a system browser.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');

async function install() {
  assert.ok(['linux', 'win32'].includes(process.platform) && process.arch === 'x64');
  const windows = process.platform === 'win32';
  const repo = 'imputnet/helium-' + (windows ? 'windows' : 'linux');
  const release = JSON.parse(execFileSync('gh', ['api', 'repos/' + repo + '/releases/latest'], {encoding:'utf8'}));
  const version = release.tag_name;
  assert.match(version, /^\d+(\.\d+)+$/);
  assert.ok(!release.draft && !release.prerelease);
  const dir = windows ? 'helium_' + version + '_x64-windows' : 'helium-' + version + '-x86_64_linux';
  const name = dir + (windows ? '.zip' : '.tar.xz');
  const asset = release.assets.find(item => item.name === name);
  assert.ok(asset, 'Missing official archive: ' + name);
  assert.match(asset.digest, /^sha256:[0-9a-f]{64}$/);
  const temp = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'helium-'));
  const archive = path.join(temp, name);
  const url = 'https://github.com/' + repo + '/releases/download/' + version + '/' + name;
  console.log('Helium', version, url);
  execFileSync(windows ? 'curl.exe' : 'curl',
    ['-fsSL', '--proto', '=https', '--retry', '3', '-o', archive, url], {stdio:'inherit'});
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
  assert.equal('sha256:' + hash.digest('hex'), asset.digest, 'Helium SHA-256 mismatch');
  // Windows ships bsdtar, which also handles ZIP archives.
  execFileSync(windows ? path.join(process.env.SystemRoot,'System32','tar.exe') : 'tar',
    ['-xf', archive, '-C', temp]);
  const browser = path.join(temp, dir, windows ? 'chrome.exe' : 'helium');
  fs.accessSync(browser, fs.constants.X_OK);
  fs.appendFileSync(process.env.GITHUB_ENV, 'CHROMIUM_PATH=' + browser + '\n');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### [Helium ' + version + '](https://github.com/' +
    repo + '/releases/tag/' + version + ') · SHA-256 verificado\n');
}

install().catch(error => { console.error(error); process.exitCode = 1; });
