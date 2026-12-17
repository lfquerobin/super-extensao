// Assemble the same unpacked extension exercised by the browser upgrade tests.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { stage } = require('./installed-files.cjs');
const { checkIntegrity } = require('./check-integrity.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'work', 'release');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'super-release-'));
try {
  stage(root, temp);
  for (const name of ['package.json', 'package-lock.json'])
    fs.copyFileSync(path.join(root, name), path.join(temp, name));
  const { version } = checkIntegrity(temp);
  for (const name of ['package.json', 'package-lock.json'])
    fs.unlinkSync(path.join(temp, name));

  // Preserve notices and provenance together with the compiled distribution.
  for (const name of ['LICENSES.md', 'docs/kuuloa-MIT.txt', 'PRIVACY.md', 'SECURITY.md']) {
    fs.mkdirSync(path.dirname(path.join(temp, name)), { recursive: true });
    fs.copyFileSync(path.join(root, name), path.join(temp, name));
  }
  fs.mkdirSync(output, { recursive: true });
  execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    [path.join(__dirname, 'release-zip.py'), temp, output, version],
    { stdio: 'inherit', cwd: root });
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
