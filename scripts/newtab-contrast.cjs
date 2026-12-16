// Sample the actual extension surface after the browser composites its blur and alpha.
const assert = require('node:assert/strict');
const sharp = require('sharp');

function luminance(rgb) {
  const [r, g, b] = rgb.map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

const wallpapers = {
  white: '#fff', black: '#000', gray: '#808080',
  stripes: 'repeating-linear-gradient(45deg, #000 0 18px, #fff 18px 36px)',
  sky: 'linear-gradient(160deg, #fff9da, #51899f 55%, #11233c)',
  artwork: 'radial-gradient(ellipse at top right, #fefa22, #fc2574 35%, #5215b6 75%, #00ffbf)',
};

module.exports = async function checkContrast(page) {
  const viewport = page.viewportSize();
  const original = await page.evaluate(() => document.documentElement.dataset.superTheme);
  const wallpaper = page.locator('.Dashboard > .Background > .Colour');
  const previous = await wallpaper.evaluate(el => el.style.cssText);
  const settings = page.locator('#super-settings');
  let textMinimum = Infinity, iconMinimum = Infinity;
  try {
    await page.mouse.move(0, 0);
    await page.locator('.Overlay button svg').first().waitFor();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(value => { document.documentElement.dataset.superTheme = value; }, theme);
      for (const [name, background] of Object.entries(wallpapers)) {
        await wallpaper.evaluate((el, value) => { el.style.background = value; }, background);
        const samples = await page.evaluate(async () => {
          const controls = ['#super-settings', '.Overlay'].map(selector => document.querySelector(selector));
          // The pending-provider icon may pulse indefinitely while the surface is already stable.
          await Promise.allSettled(controls.flatMap(el => el.getAnimations({ subtree: true })
            .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished)));
          return controls.map((el, i) => {
            const rect = el.getBoundingClientRect();
            const content = el.querySelector(i ? 'button svg' : 'span');
            const css = getComputedStyle(content);
            let opacity = 1;
            for (let node = content; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
            // Padding at the vertical center is free of borders, glyphs and rounded corners.
            return { x: Math.round(rect.left + 3), y: Math.round(rect.top + rect.height / 2),
              color: i ? css.stroke : css.color, opacity, width: content.getBoundingClientRect().width };
          });
        });
        const shot = await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height: 72 }, scale: 'css' });
        const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        for (const [i, sample] of samples.entries()) {
          const label = [theme, name, i ? 'icon' : 'label'].join(' ');
          assert.equal(sample.opacity, 1, label);
          assert.ok(sample.width > 0, label);
          const offset = (sample.y * info.width + sample.x) * info.channels;
          const surface = luminance([...data.subarray(offset, offset + 3)]);
          const ink = luminance(sample.color.match(/[0-9]+/g).map(Number));
          const contrast = (Math.max(surface, ink) + .05) / (Math.min(surface, ink) + .05);
          assert.ok(contrast >= (i ? 3 : 4.5), label + ' contrast ' + contrast);
          if (i) iconMinimum = Math.min(iconMinimum, contrast);
          else textMinimum = Math.min(textMinimum, contrast);
        }
      }
    }
    const resting = await settings.evaluate(el => getComputedStyle(el).backgroundColor);
    await settings.hover();
    const hover = await settings.evaluate(async el => {
      await Promise.all(el.getAnimations().map(a => a.finished));
      return getComputedStyle(el).backgroundColor;
    });
    assert.notEqual(resting, hover);
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    await settings.focus();
    assert.equal(await settings.evaluate(el => getComputedStyle(el).outlineWidth), '2px');
    await settings.blur();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: viewport.height });
      const bar = await page.locator('.Overlay').boundingBox();
      const button = await settings.boundingBox();
      const note = await page.locator('.Slot.topLeft > .Widget').first().boundingBox();
      assert.ok(bar.x + bar.width < button.x && button.x + button.width <= width, 'controls at ' + width);
      assert.ok(note.y >= bar.y + bar.height, 'widget at ' + width);
    }
    console.log('PASS newtab contrast: 2 themes x 6 backgrounds, text min ' + textMinimum.toFixed(2)
      + ', icon min ' + iconMinimum.toFixed(2) + ', hover, focus and 320/390/1280 layouts');
  } finally {
    await page.setViewportSize(viewport);
    await wallpaper.evaluate((el, value) => { el.style.cssText = value; }, previous);
    await page.evaluate(value => {
      if (value == null) delete document.documentElement.dataset.superTheme;
      else document.documentElement.dataset.superTheme = value;
    }, original);
  }
};
