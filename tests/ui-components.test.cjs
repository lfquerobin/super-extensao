const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const postcss = require("../vpn/node_modules/postcss");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

// jsdom does not resolve custom properties. Resolve the selected theme for this
// cascade check; the shipped, scoped motor CSS remains part of the stylesheet.
function themeTokens(theme) {
  const tokens = {};
  for (const file of ["ui-components.css", "ui-theme.css"]) {
    postcss.parse(read(file)).walkRules((rule) => {
      if (rule.selector !== ":root" && !(theme === "light" && rule.selector.includes(':root[data-theme="light"]'))) return;
      rule.walkDecls(/^--/, (decl) => { tokens[decl.prop] = decl.value; });
    });
  }
  return tokens;
}
function stylesheet(theme) {
  const tokens = themeTokens(theme);
  return ["ui-components.css", "ui-theme.css", "popup.css", "popup-panels.css"].map((file) => {
    const css = postcss.parse(read(file));
    css.walkAtRules((rule) => {
      if (["import", "-moz-document"].includes(rule.name)) rule.remove();
    });
    let text = css.toString();
    for (let i = 0; i < 5; i++) text = text.replace(/var\((--[\w-]+)(?:,([^()]*))?\)/g, (match, key, fallback) => tokens[key] || fallback || match);
    return text;
  }).join("\n");
}
function luminance(hex) {
  if (hex.length === 4) hex = hex.replace(/[a-f\d]/gi, digit => digit.repeat(2));
  const [r,g,b] = hex.slice(1).match(/../g).map(pair => {
    const v = parseInt(pair,16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
function checkContrast(tokens, backgrounds, foregrounds) {
  for (const background of backgrounds) {
    for (const foreground of foregrounds) {
      const a = luminance(tokens[foreground]), b = luminance(tokens[background]);
      const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
      assert.ok(ratio >= (foreground === "--control-border" ? 3 : 4.5),
        `${foreground} / ${background} = ${ratio}`);
    }
  }
}
for (const theme of ["dark", "light"]) {
  test(`contraste das ações durante hover e clique no tema ${theme}`, () => {
    checkContrast(themeTokens(theme), ["--hover-bg", "--pressed-bg"],
      ["--text", "--muted", "--accent", "--interactive", "--danger"]);
  });
  test(`contraste de campos, foco e texto em superfícies do tema ${theme}`, () => {
    checkContrast(themeTokens(theme), ["--bg", "--surface", "--raised", "--accent-bg"],
      ["--control-border", "--accent", "--text", "--muted", "--interactive", "--success", "--warning", "--danger"]);
    const css = postcss.parse(read("ui-components.css"));
    for (const selector of [".ui-control", ".ui-select", ".ui-search", ".ui-color", ".ui-switch", ".ui-card"]) {
      const rule = css.nodes.find(node => node.selector === selector);
      const property = selector === ".ui-switch" ? "background" : "border";
      const expected = selector === ".ui-card" ? "var(--line)" : "var(--control-border)";
      assert.ok(rule.nodes.find(node => node.prop === property).value.includes(expected), selector);
    }
  });
  test(`shared controls survive the sync engine reset and match VPN and cleanup (${theme})`, () => {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (error) => errors.push(error.message));
    const dom = new JSDOM(`<body><main>
      <button class="ui-button" id="local-button">Add</button>
      <input class="ui-control" id="local-field">
      <article class="ui-card" id="local-card"></article>
      <p class="ui-notice ui-notice-error" id="local-error">Failed</p>
      <section id="syncPanel"><div class="sync-workspace">
        <button class="sync-button ui-button" id="sync-button">Sync</button>
        <button class="sync-native-button ui-button" id="engine-button">Save</button>
        <div class="sync-form"><input class="ui-control" id="sync-field"></div>
        <article class="sync-profile ui-card" id="sync-card"></article>
        <p class="ui-notice sync-notice sync-error ui-notice-error" id="sync-error">Failed</p>
      </div></section>
      <section id="vpnPanel"><div class="vpn-app">
        <button class="vpn-button ui-button" id="vpn-button">Refresh</button>
        <label class="vpn-field"><input class="ui-control" id="vpn-field"></label>
        <article class="vpn-card ui-card" id="vpn-card"></article>
        <p class="vpn-error ui-notice ui-notice-error" id="vpn-error">Failed</p>
      </div></section>
      </main></body>`, { virtualConsole: vc });
    try {
      const doc = dom.window.document;
      const style = doc.createElement("style");
      style.textContent = stylesheet(theme);
      doc.head.append(style);
      assert.deepEqual(errors, []);
      const appearance = (id, properties) => {
        const computed = dom.window.getComputedStyle(doc.getElementById(id));
        return Object.fromEntries(properties.map((key) => [key, computed[key]]));
      };
      const controls = ["minHeight", "padding", "borderRadius", "backgroundColor", "color", "fontSize", "lineHeight"];
      for (const id of ["sync-button", "vpn-button", "engine-button"]) assert.deepEqual(appearance(id, controls), appearance("local-button", controls), id);
      for (const id of ["sync-field", "vpn-field"]) assert.deepEqual(appearance(id, controls), appearance("local-field", controls), id);
      for (const id of ["sync-card", "vpn-card"]) assert.deepEqual(appearance(id, ["padding", "borderRadius", "backgroundColor", "borderColor"]), appearance("local-card", ["padding", "borderRadius", "backgroundColor", "borderColor"]), id);
      for (const id of ["sync-error", "vpn-error"]) assert.deepEqual(appearance(id, controls), appearance("local-error", controls), id);
    } finally { dom.window.close(); }
  });
}
test('keyboard focus belongs to the compound field and remains inset on regular controls', () => {
  const dom = new JSDOM('<button class="ui-button">Long action</button><label class="ui-focus-within ui-search"><input class="ui-control"></label>', { pretendToBeVisual: true });
  try {
    const doc = dom.window.document, style = doc.createElement('style');
    style.textContent = stylesheet('light'); doc.head.append(style);
    const button = doc.querySelector('button'); button.focus();
    const buttonStyle = dom.window.getComputedStyle(button);
    assert.match(buttonStyle.outline, /2px solid/);
    assert.equal(buttonStyle.outlineOffset, 'calc(-1 * 2px)');
    doc.querySelector('input').focus();
    assert.equal(dom.window.getComputedStyle(doc.querySelector('input')).outline, 'none');
    assert.match(dom.window.getComputedStyle(doc.querySelector('label')).outline, /2px solid/);
    assert.equal(buttonStyle.overflowWrap, 'anywhere');
    assert.equal(buttonStyle.whiteSpace, 'normal');
  } finally { dom.window.close(); }
});
test('o foco se distingue do preenchimento de ações primárias e switches ligados', () => {
  const css = postcss.parse(read('ui-components.css'));
  function value(selector, prop) {
    return css.nodes.find(rule => rule.selector === selector).nodes.find(node => node.prop === prop).value;
  }
  assert.equal(value('.ui-button-primary', 'background'), 'var(--accent)');
  assert.equal(value('.ui-button-primary:focus-visible', 'outline-color'), 'var(--bg)');
  assert.equal(value(':is(.ui-switch, .ui-checkbox, .ui-radio, .ui-check input):focus-visible', 'outline-offset'), 'var(--focus-width)');
  assert.equal(value('.ui-switch::before', 'background'), 'var(--bg)');
  assert.equal(value('.ui-switch::before', 'left'), '3px');
  assert.equal(value('.ui-switch::before', 'transform'), 'translateX(0)');
  assert.equal(value('.ui-switch:checked::before', 'transform'), 'translateX(13px)');
  const map = read('newtab/src/plugins/widgets/bookmarkMap/BookmarkMap.css');
  assert.match(map, /\.bm-search-panel:has\(\.bm-search-field input:focus\)\s*\{\s*outline: var\(--focus-width\) solid var\(--accent\)/);
  assert.match(map, /\.bm-order select\s*\{[^}]*var\(--control-border\)/);
});
test('new-tab settings and spare page consume the shared palette rather than a second theme', () => {
  const css = postcss.parse(read('newtab/integration.css'));
  const settings = css.nodes.find(rule => rule.selector === '.Settings');
  const declarations = Object.fromEntries(settings.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
  for (const token of ['bg', 'surface', 'raised', 'text', 'muted', 'line', 'accent', 'accent-bg'])
    assert.equal(declarations['--se-' + token], `var(--${token})`);
  assert.match(read('newtab/integration.css'), /@import url\("\.\.\/ui-theme\.css"\)/);
  assert.match(read('spare-tab.css'), /@import url\("ui-theme\.css"\)/);
  assert.doesNotMatch(read('spare-tab.css'), /prefers-color-scheme|#[0-9a-f]{3,8}\b/i);
});

test("popup keeps its preferred width without forcing narrow Chromium windows to scroll", () => {
  const css = postcss.parse(read("popup.css"));
  const sizes = {};
  css.walkRules(rule => {
    if (rule.parent.type !== "root") return;
    if (!rule.selectors.some(selector => ["html", "body", ":root"].includes(selector))) return;
    rule.walkDecls(/^(min-width|min-inline-size)$/, decl => assert.match(decl.value, /^(0(px)?|auto)$/));
    if (rule.selector === "body") rule.walkDecls(decl => { sizes[decl.prop] = decl.value; });
  });
  assert.equal(sizes.width, "520px");
  assert.equal(sizes["max-width"], "100%");
});

test("component styles do not override the same top-level property in a second rule", () => {
  // Separate media queries and fallbacks within a single rule are intentional.
  const duplicates = [];
  for (const file of ["ui-components.css", "popup.css", "spare-tab.css", "vpn-blocked.css",
    "sync/source/interface.css", "vpn/source/interface.css", "newtab/integration.css"]) {
    const seen = new Map();
    postcss.parse(read(file)).each(rule => {
      if (rule.type !== "rule") return;
      rule.each(decl => {
        if (decl.type !== "decl") return;
        const key = rule.selector + " " + decl.prop;
        const previous = seen.get(key);
        if (previous && previous.parent !== rule)
          duplicates.push(file + " " + key + " at " + previous.source.start.line + " and " + decl.source.start.line);
        seen.set(key, decl);
      });
    });
  }
  assert.deepEqual(duplicates, []);
});
