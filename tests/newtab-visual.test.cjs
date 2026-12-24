const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..', 'newtab');
const catalog = require('../newtab/src/locales/ui-pt-BR.json');

test('bookmark forms and notices can scroll within the available height below the map header', () => {
  const postcss = require('../vpn/node_modules/postcss');
  const stylesheet = path.join(root, 'src/plugins/widgets/bookmarkMap/BookmarkMap.css');
  const css = postcss.parse(fs.readFileSync(stylesheet, 'utf8'));
  const declarations = selector => {
    const result = {};
    css.walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(decl => { result[decl.prop] = decl.value; });
    });
    return result;
  };
  const top = declarations('.bm-editor').top;
  assert.equal(top, declarations('.bm-notice').top);
  for (const name of ['.bm-editor.ui-card', '.bm-notice']) {
    const styles = declarations(name);
    assert.equal(styles['max-height'], 'calc(100dvh - ' + top + ' - var(--space-3))');
    assert.equal(styles.overflow, 'auto');
    assert.equal(styles['overscroll-behavior'], 'contain');
  }
});

test('new tab has styles before module lookup and starts scripts without waiting for reader storage', async () => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), {
    url: 'https://extension.test/newtab/index.html', runScripts: 'outside-only',
  });
  const w = dom.window;
  try {
    const styles = () => [...w.document.querySelectorAll('link[rel="stylesheet"]')].map(link => link.getAttribute('href'));
    assert.deepEqual(styles(), ['integration.css']);
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    w.chrome = { storage: { local: { get: () => pending }, onChanged: { addListener() {} } } };
    w.SuperModules = { read: async () => ({ newtab: true }) };
    w.eval(fs.readFileSync(path.join(root, 'loader.js'), 'utf8'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(styles(), ['main.css', 'integration.css']);
    const scripts = [...w.document.scripts].slice(-3);
    assert.deepEqual(scripts.map(s => s.getAttribute('src')), ['polyfills.js', 'main.js', 'integration.js']);
    assert.ok(scripts.every(s => s.async === false));
    finish({});
    await w.superReaderReady;
  } finally { w.close(); }
});

test('disabled new tab loads the shared theme and controls through one stylesheet chain', async () => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  try {
    w.chrome = { storage: { onChanged: { addListener() {} } } };
    w.SuperModules = { read: async () => ({ newtab: false }) };
    w.SuperPreferences = { bindTheme() {} };
    w.eval(fs.readFileSync(path.join(root, 'loader.js'), 'utf8'));
    await new Promise(resolve => setImmediate(resolve));
    const links = [...w.document.querySelectorAll('link[rel="stylesheet"]')];
    assert.deepEqual(links.map(link => link.getAttribute('href')), ['integration.css']);
    const integration = fs.readFileSync(path.join(root, 'integration.css'), 'utf8');
    assert.equal(integration.match(/@import.*ui-theme\.css/g)?.length, 1);
    assert.doesNotMatch(integration, /@import.*ui-components\.css|select\.primary/);
    const theme = fs.readFileSync(path.join(root, '../ui-theme.css'), 'utf8');
    assert.equal(theme.match(/@import.*ui-components\.css/g)?.length, 1);
  } finally { w.close(); }
});

test('Portuguese covers static new tab messages, their placeholders, topics and bundled icon labels', () => {
  const variables = text => (text.match(/\{\w+\}/g) || []).sort();
  for (const [english, portuguese] of Object.entries(catalog)) {
    assert.ok(portuguese.trim(), english);
    assert.deepEqual(variables(portuguese), variables(english), english);
  }
  function check(node, file) {
    if (ts.isConditionalExpression(node)) {
      check(node.whenTrue, file);
      check(node.whenFalse, file);
    } else if (ts.isStringLiteralLike(node)) {
      assert.ok(Object.hasOwn(catalog, node.text.trim()), file + ' — ' + node.text);
    }
  }
  function scan(folder) {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, item.name);
      if (item.isDirectory()) scan(file);
      if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
      const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
      function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
            node.expression.text === 't' && node.arguments.length) check(node.arguments[0], file);
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  for (const dir of ['dashboard', 'editor', 'engine', 'src']) scan(path.join(root, dir));
  for (const topic of require('../newtab/src/plugins/backgrounds/unsplash/topics.json')) {
    assert.ok(catalog[topic.title]?.trim(), topic.title);
  }
  const icons = require('../newtab/node_modules/feather-icons/dist/icons.json');
  const labels = require('../newtab/src/locales/icons-pt-BR.json');
  for (const icon of Object.keys(icons)) assert.ok(labels[icon]?.trim(), icon);
});

test('new tab visual notices match the locked packages and installed license texts', () => {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n').trim();
  const notices = read('THIRD-PARTY-NOTICES.txt');
  const lock = require('../newtab/package-lock.json');
  for (const name of ['feather-icons', 'normalize.css', 'github-calendar']) {
    const folder = 'node_modules/' + name;
    const { version, resolved } = lock.packages[folder];
    const license = read(folder + (name === 'normalize.css' ? '/LICENSE.md' : '/LICENSE'));
    assert.ok(notices.includes([name + '@' + version, resolved, license].join('\n')), name);
  }
});
