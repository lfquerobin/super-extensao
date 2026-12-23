// Compare the installed styles with both OS animation preferences.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright');

async function checkInteractions(browser) {
  const page = await browser.newPage();
  await page.setContent(`
    <button class="ui-button" id="press"><svg aria-hidden="true"></svg>Action</button>
    <input type="checkbox" class="ui-switch">
    <section class="ui-async-state ui-notice" aria-busy="true"><p>Saving</p></section>
    <progress class="ui-progress"></progress>
    <dialog class="ui-modal"><button>Close</button></dialog>`);
  for (const file of ['ui-components.css', 'ui-theme.css']) {
    const css = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    await page.addStyleTag({content: css.replace(/@import[^;]+;/g, '')});
  }

  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({reducedMotion});
    const button = page.locator('#press');
    await button.hover();
    const box = await button.boundingBox();
    const duration = () => button.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
    const hover = await duration();
    await page.mouse.down();
    const press = await duration();
    assert.ok(press > 0 && press < hover, 'press responds faster than hover');
    assert.deepEqual(await button.boundingBox(), box, 'press keeps the target fixed');
    await page.mouse.up();

    const result = await page.evaluate(async () => {
      const toggle = document.querySelector('.ui-switch');
      const thumb = () => getComputedStyle(toggle, '::before');
      const start = new DOMMatrix(thumb().transform).m41;
      toggle.click();
      await Promise.allSettled(toggle.getAnimations({subtree: true}).map(a => a.finished));
      const delta = new DOMMatrix(thumb().transform).m41 - start;
      const panel = document.querySelector('dialog');
      const opacityTransition = () => panel.getAnimations().find(a => a.transitionProperty === 'opacity');
      panel.showModal();
      const enter = opacityTransition();
      await enter?.finished;
      panel.close();
      const exit = opacityTransition();
      const released = !panel.open && getComputedStyle(panel).pointerEvents === 'none';
      await exit?.finished;

      const state = document.querySelector('.ui-async-state');
      const progress = document.querySelector('progress');
      const spinner = () => getComputedStyle(state.firstElementChild, '::before').animationName;
      state.dataset.state = 'loading';
      state.setAttribute('aria-busy', 'true');
      const loading = spinner();
      const sweep = getComputedStyle(progress).animationName;
      progress.value = .4;
      const determinate = getComputedStyle(progress).animationName;
      progress.removeAttribute('value');
      state.dataset.state = 'success';
      state.setAttribute('aria-busy', 'false');
      return {delta, motion: thumb().transitionProperty, released,
        enter: enter?.effect.getTiming().duration, exit: exit?.effect.getTiming().duration,
        loading, sweep, determinate, settled: spinner(), feedback: getComputedStyle(state).animationName};
    });
    assert.equal(Math.abs(result.delta), 13);
    assert.equal(result.motion, 'transform');
    assert.ok(result.released && result.enter > result.exit && result.exit > 0, JSON.stringify(result));
    assert.equal(result.loading, 'ui-busy');
    assert.equal(result.sweep, 'ui-progress-sweep');
    assert.equal(result.determinate, 'none');
    assert.equal(result.settled, 'none');
    assert.equal(result.feedback, 'ui-feedback');
    console.log('PASS press, switch, dialog enter/exit, loading and feedback', reducedMotion);
  }
  await page.close();
}

async function main() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <div class="bm-background-effects"></div>
      <div class="Dashboard"><div class="Background"><div data-wallpaper-incoming></div></div></div>
      <dialog open class="bm-dialog"><div class="bm-spotify-backdrop"><img data-incoming></div></dialog>
      <div class="bm-spotify-viewer"></div><div class="Overlay"></div>
      <button id="super-settings"></button><button class="ui-button"></button>
      <div id="syncPanel"><span class="spinning"></span></div>
      <div id="vpnPanel" data-status="connecting"><div data-status="connecting"><span class="vpn-status-dot"></span></div></div>`);
    for (const file of ['newtab/main.css','newtab/integration.css','ui-components.css','popup-panels.css']) {
      await page.addStyleTag({path: path.resolve(__dirname, '..', file)});
    }
    const mapEffects = new Set(['.bm-background-effects', '.Background', '.bm-dialog',
      '.bm-spotify-backdrop', '.bm-spotify-viewer', 'img[data-incoming]']);
    for (const reducedMotion of ['no-preference', 'reduce']) {
      await page.emulateMedia({reducedMotion});
      const durations = await page.evaluate(() => {
        const result = {};
        for (const selector of ['.bm-background-effects','.Background','.bm-dialog','.bm-spotify-backdrop',
          '.bm-spotify-viewer','.Overlay','#super-settings','.ui-button']) {
          result[selector] = getComputedStyle(document.querySelector(selector)).transitionDuration;
        }
        for (const selector of ['img[data-incoming]', '[data-wallpaper-incoming]', '.spinning', '.vpn-status-dot']) {
          result[selector] = getComputedStyle(document.querySelector(selector)).animationDuration;
        }
        return result;
      });
      for (const [selector, duration] of Object.entries(durations)) {
        if (reducedMotion === 'reduce' && mapEffects.has(selector)) {
          assert.equal(duration, '0s', selector);
        } else {
          assert.ok(parseFloat(duration) > 0.01, selector + ' ' + reducedMotion + ': ' + duration);
        }
      }

    }
    console.log('PASS motion with no-preference and reduce');
    await checkInteractions(browser);
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
