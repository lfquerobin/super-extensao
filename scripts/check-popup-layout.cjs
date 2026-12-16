// Optional native regression. Use Playwright with an extension-capable Chromium executable.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

function measure() {
  const errors = [];
  const scope = document.querySelector('dialog[open]') || document;
  const controls = scope.querySelectorAll('input,select,textarea,button,a[href],summary,[tabindex="0"]');
  function check(el, focused) {
    const rect = el.getBoundingClientRect();
    const name = el.id || el.className || el.tagName;
    if (rect.left < -1 || rect.right > innerWidth + 1 || Math.abs(scrollX) > 1)
      errors.push([name, focused, rect.left, rect.right, scrollX]);
    if (focused) {
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!el.contains(hit) && !el.labels?.[0]?.contains(hit)) errors.push([name, 'covered', hit?.id || hit?.className]);
    }
  }
  for (const el of scope.querySelectorAll('html,body,main,nav,section,fieldset,button,a,#vpnPanel,#syncPanel,.ui-domain-list')) {
    if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      errors.push([el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]);
  }
  for (const el of controls) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
    check(el, false);
    if (el.matches(':disabled')) continue;
    el.focus();
    if (Math.abs(scrollX) > 1) errors.push([el.id, 'focus', scrollX]);
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    check(el, true);
  }
  for (const field of scope.querySelectorAll('#listMode,#cacheListMode,#localStorageListMode,#importMode,#importTarget')) {
    if (!field.clientWidth) continue;
    const rect = field.getBoundingClientRect();
    const gap = rect.top - field.closest('label').querySelector('span').getBoundingClientRect().bottom;
    if (Math.abs(rect.height-40) > 1 || Math.abs(gap-6) > 1 || getComputedStyle(field).borderRadius !== '8px')
      errors.push([field.id, 'field', rect.height, gap]);
  }
  return errors;
}

async function run() {
  const root = path.resolve(__dirname, '..');
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROMIUM_PATH,
    headless: !process.argv.includes('--visible'),
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-extensions-except=' + root, '--load-extension=' + root],
    viewport: {width:520,height:700}
  });
  try {
    ctx.setDefaultTimeout(8000);
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({enabled:false,tabGuard:{enabled:false}}));
    const page = await ctx.newPage();
    await page.goto(new URL('/popup.html',worker.url()).href);
    await page.waitForSelector('#tab-exceptions');
    await worker.evaluate(() => chrome.action.openPopup());
    await page.waitForFunction(() => chrome.extension.getViews({type:'popup'})[0]?.document.readyState === 'complete');
    const popup = await page.evaluate(() => {
      const view = chrome.extension.getViews({type:'popup'})[0];
      const doc = view.document;
      const result = [view.innerWidth,view.innerHeight,doc.documentElement.scrollWidth,doc.body.offsetWidth];
      for (const id of ['language','tab-modules','popupResize']) {
        const rect = doc.getElementById(id).getBoundingClientRect();
        if (rect.right > view.innerWidth+1 || rect.bottom > view.innerHeight+1) throw Error(id);
      }
      view.close();
      return result;
    });
    console.log(ctx.browser().version(), 'popup', popup);
    assert.ok(popup[0] >= 360 && popup[2] <= popup[0]+1 && popup[3] === Math.min(520,popup[0]));
    const failures = new Set();
    const verify = async label => {
      for (const error of await page.evaluate(measure)) failures.add(JSON.stringify([label,...error]));
    };
    for (const locale of ['pt-BR','en']) for (const theme of ['dark','light']) {
      await page.selectOption('#language',locale);
      await page.selectOption('#theme',theme);
      await page.waitForFunction(([l,t]) => document.documentElement.lang === l && document.documentElement.dataset.superTheme === t,[locale,theme]);
      for (const zoom of [1,1.25,1.5,1.75,2]) {
        const actual = await page.evaluate(async z => {
          const {id} = await chrome.tabs.getCurrent();
          await chrome.tabs.setZoom(id,z);
          return chrome.tabs.getZoom(id);
        },zoom);
        assert.ok(Math.abs(actual-zoom)<0.001);
        for (const width of zoom <= 1.25 ? [360,416,425,520,620,880] : [360,520]) {
          await page.setViewportSize({width:Math.round(width*zoom),height:700});
          await page.waitForFunction(w => innerWidth === w,width);
          console.log(locale,theme,actual,await page.evaluate(() => [innerWidth,innerHeight,devicePixelRatio,document.body.offsetWidth]));
          await page.click('#section-cleanup');
          for (const tab of ['cleanup','exceptions','cache','local-storage','bookmarks','autoplay','tabs','sync','vpn','modules']) {
            await page.click('#tab-'+tab);
            await page.waitForSelector('#panel-'+tab);
            if (tab === 'vpn') await page.waitForSelector('.vpn-welcome');
            await verify(tab);
            if (tab === 'sync') {
              for (const [index,selector] of [[1,'.sync-service'],[3,'.sync-connections .ui-field'],[0,'.sync-overview']]) {
                await page.locator('#syncSubmenu a').nth(index).click();
                await page.waitForSelector(selector);
                await verify('sync'+index);
              }
            }
          }
        }
      }
    }
    await page.evaluate(async () => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id,1));
    await page.setViewportSize({width:360,height:700});
    await page.click('#section-cleanup');
    await page.click('#tab-cleanup');
    const grip = page.locator('#popupResize');
    for (const [key,height] of [['End',600],['ArrowUp',580],['Home',360],['ArrowDown',380],['Home',360]]) {
      await grip.press(key);
      assert.equal(await grip.getAttribute('aria-valuenow'),String(height));
    }
    await page.click('[data-preset="strong"]');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('[data-confirm="accept"]:focus').count());
    await page.keyboard.press('Shift+Tab');
    assert.ok(await page.locator('[data-confirm="cancel"]:focus').count());
    await verify('dialog');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-preset="strong"]:focus');
    await page.click('#tab-exceptions');
    await page.fill('#domainInput','invalid domain');
    await page.press('#domainInput','Enter');
    await page.waitForSelector('#error');
    assert.ok(await page.evaluate(() => {
      const main = document.querySelector("main").getBoundingClientRect();
      const error = document.querySelector("#error").getBoundingClientRect();
      return error.top >= main.top-1 && error.bottom <= main.bottom+1;
    }), "error must be visible without scrolling the minimum-height popup");
    await verify('error');
    await page.evaluate(() => chrome.storage.local.set({
      excludedSites:Array.from({length:30},(_,i) => 'site'+i+'.'+'a'.repeat(60)+'.example.test')
    }));
    await page.reload();
    await page.waitForSelector('#domainList li:nth-child(30)');
    await verify('long list');
    for (const tab of ['sync','vpn','modules']) {
      await page.click('#tab-'+tab);
      if (tab === 'sync') await page.waitForSelector('.sync-overview');
      if (tab === 'vpn') await page.waitForSelector('.vpn-welcome');
      await verify('minimum height '+tab);
    }
    const box = await grip.boundingBox();
    assert.equal(box.y+box.height,360);
    await page.mouse.move(180,box.y+8);
    await page.mouse.down();
    await page.mouse.move(180,box.y+88,{steps:4});
    await page.mouse.up();
    await page.waitForFunction(async () => (await chrome.storage.local.get('popupHeight')).popupHeight === 440);
    await worker.evaluate(() => chrome.action.openPopup());
    await page.waitForFunction(() => chrome.extension.getViews({type:'popup'})[0]?.document.body?.offsetHeight === 440);
    console.log('Reopened popup at 440px');
    assert.deepEqual([...failures],[]);
  } finally {
    await ctx.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
