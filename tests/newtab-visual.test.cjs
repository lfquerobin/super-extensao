const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..', 'newtab');
const catalog = require('../newtab/src/locales/ui-pt-BR.json');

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
