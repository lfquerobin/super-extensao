// Exercise the shipped CSS cascade with actual pointer, keyboard and system colors.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <main>
        <div class="ui-actions">
          <button class="ui-button" id="action">Adicionar</button>
          <button class="ui-button ui-button-primary" id="primary">Conectar</button>
          <button class="ui-button ui-button-icon" aria-label="Voltar"><svg></svg></button>
          <button class="ui-button" disabled>Indisponível</button>
        </div>
        <nav class="ui-nav main-nav"><button class="ui-tab tab active">Limpeza</button></nav>
        <nav class="ui-submenu"><a href="#" class="tab" aria-current="page">Perfis</a>
          <button class="ui-button tab" aria-current="page">VPN</button></nav>
        <label class="ui-field">Domínio<input class="ui-control" aria-invalid="true"></label>
        <div id="syncPanel"><label class="ui-check"><input type="checkbox" class="ui-switch" role="switch" checked><span>Ao iniciar o navegador</span></label></div>
        <div class="ui-notice ui-notice-error">Falha</div>
      </main>`);
    // Resolve local imports in order, without relying on file URLs or extension APIs.
    for (const file of ['ui-components.css', 'ui-theme.css', 'popup.css', 'popup-panels.css']) {
      const css = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      await page.addStyleTag({ content: css.replace(/@import[^;]+;/g, '') });
    }
    // Sample final colors even if the runner is drawing at a low frame rate.
    await page.addStyleTag({ content: '* { transition: none !important; }' });
    const style = (selector, key) => page.locator(selector).evaluate((el, prop) => getComputedStyle(el)[prop], key);
    const toggle = page.getByRole('switch');
    for (const checked of [true, false]) {
      await toggle.setChecked(checked);
      const bounds = await toggle.evaluate(el => {
        const track = el.getBoundingClientRect();
        const thumb = getComputedStyle(el, '::before');
        const x = parseFloat(thumb.left) + new DOMMatrix(thumb.transform).m41;
        return {
          width: track.width, height: track.height,
          inside: x >= 0 && x + parseFloat(thumb.width) <= track.width,
          gap: el.nextElementSibling.getBoundingClientRect().left - track.right,
        };
      });
      assert.equal(bounds.width, 32);
      assert.equal(bounds.height, 19);
      assert.ok(bounds.inside && bounds.gap > 0);
    }
    await toggle.check();
    const action = page.locator('#action');
    const palettes = new Set();
    for (const theme of ['dark', 'light']) {
      await page.mouse.move(0, 0);
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const base = await style('#action', 'backgroundColor');
      palettes.add(base);
      assert.equal(await style('#action', 'height'), '36px');
      assert.equal(await style('.ui-button-icon', 'width'), '30px');
      assert.equal(await style('svg', 'width'), '16px');
      assert.equal(await style('.ui-control', 'height'), '40px');
      assert.equal(await style('.ui-field', 'rowGap'), '6px');
      assert.equal(await style('.ui-control', 'borderColor'), await style('.ui-notice-error', 'color'));
      assert.notEqual(await style('.ui-control', 'boxShadow'), 'none');
      assert.equal(await style('.ui-notice-error', 'borderInlineStartWidth'), '3px');
      for (const tab of ['.ui-tab', 'a.tab', 'button[aria-current]']) {
        assert.equal(await style(tab, 'color'), await style('.ui-tab', 'color'));
        assert.equal(await style(tab, 'backgroundColor'), base);
        assert.equal(await style(tab, 'textDecorationLine'), 'underline');
      }
      await action.hover();
      const hover = await style('#action', 'backgroundColor');
      await page.mouse.down();
      const pressed = await style('#action', 'backgroundColor');
      await page.mouse.up();
      assert.equal(new Set([base, hover, pressed]).size, 3);
      await page.keyboard.press('Tab');
      assert.equal(await style('#primary', 'outlineWidth'), '2px');
      assert.notEqual(await style('#primary', 'outlineColor'), await style('#primary', 'backgroundColor'));
      await page.locator('button:disabled').hover();
      assert.equal(await style('button:disabled', 'backgroundColor'), base);
      assert.ok(Number(await style('button:disabled', 'opacity')) < 1);
    }
    assert.equal(palettes.size, 2);
    await page.emulateMedia({ forcedColors: 'active' });
    assert.equal(await style('.ui-switch', 'forcedColorAdjust'), 'none');
    assert.notEqual(await style('.ui-switch', 'backgroundColor'),
      await page.locator('.ui-switch').evaluate(el => getComputedStyle(el, '::before').backgroundColor));
    console.log('PASS design system: dark, light, pointer, focus, validation, disabled and forced colors');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
