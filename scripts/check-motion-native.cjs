// Compare the installed styles with both OS animation preferences.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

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
    let normal;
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
        assert.ok(parseFloat(duration) > 0.01, selector + ' ' + reducedMotion + ': ' + duration);
      }
      if (normal) assert.deepEqual(durations, normal);
      normal = durations;
    }
    console.log('PASS motion with no-preference and reduce', normal);
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
