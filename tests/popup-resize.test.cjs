const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function resizeFixture(t, options = {}) {
  const dom = new JSDOM(fs.readFileSync(require.resolve('../popup.html'), 'utf8'), {runScripts:'outside-only'});
  const w = dom.window;
  t.after(() => w.close());
  const grip = w.document.getElementById('popupResize');
  const feedback = w.document.getElementById('popupHeightSave');
  let captured = false;
  grip.setPointerCapture = () => { captured = true; };
  grip.hasPointerCapture = () => captured;
  grip.releasePointerCapture = () => { captured = false; };
  const saved = [];
  w.chrome = {storage:{local:{
    get: options.get || (async () => ({popupHeight:460})),
    set: async ({popupHeight}) => {
      await options.set?.(popupHeight);
      saved.push(popupHeight);
    },
  }}};
  let locale = 'pt_BR', refresh;
  w.SuperI18n = {
    watch(fn) { refresh = fn; },
    t(key) { return require('../_locales/' + locale + '/messages.json')[key].message; },
  };
  for (const name of ['ui/async-state.js','ui/autosave.js','src/popup/popup-resize.js']) {
    w.eval(fs.readFileSync(require.resolve('../' + name),'utf8'));
  }
  await settle();
  return {
    grip, feedback, saved,
    english() { locale = 'en'; refresh(); },
    height() { return w.document.documentElement.style.getPropertyValue('--popup-height'); },
    key(key) { grip.dispatchEvent(new w.KeyboardEvent('keydown',{key,cancelable:true})); },
    pointer(name,screenY) { grip.dispatchEvent(new w.MouseEvent(name,{button:0,screenY,cancelable:true})); },
  };
}

test('popup height restores, drags with screen coordinates, clamps and saves on release', async t => {
  const f = await resizeFixture(t);
  assert.equal(f.height(), '460px');
  f.pointer('pointerdown',500);
  f.pointer('pointermove',580);
  assert.equal(f.height(), '540px');
  assert.deepEqual(f.saved, []);
  f.pointer('pointerup',580);
  await settle();
  assert.deepEqual(f.saved, [540]);
  assert.equal(f.grip.hasPointerCapture(), false);
  f.key('End');
  assert.equal(f.height(), '600px');
  f.pointer('pointerdown',500);
  f.pointer('pointermove',100);
  assert.equal(f.height(), '360px');
  f.pointer('pointercancel',100);
  await settle();
  assert.equal(f.saved.at(-1), 360);
  f.pointer('dblclick',500);
  await settle();
  assert.equal(f.grip.getAttribute('aria-valuenow'), '580');
  assert.equal(f.saved.at(-1), 580);
});

test('as gravações de altura são serializadas e o último tamanho prevalece após nova tentativa', async t => {
  let release, fail = true;
  const pending = new Promise(resolve => { release = resolve; });
  const calls = [];
  const f = await resizeFixture(t, {async set(height) {
    calls.push(height);
    if (calls.length === 1) await pending;
    else if (fail) throw Error('private');
  }});
  f.key('ArrowDown');
  await settle();
  f.key('ArrowDown');
  f.key('ArrowDown');
  await settle();
  assert.deepEqual(calls, [480]);
  assert.equal(f.height(), '520px');
  assert.equal(f.feedback.textContent, '');
  assert.equal(f.feedback.querySelector('[data-state=success]'), null);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.match(f.feedback.querySelector('[role=status][aria-busy=true]').textContent, /Salvando/);
  release();
  await settle();
  assert.deepEqual(calls, [480,520]);
  assert.deepEqual(f.saved, [480]);
  const doc = f.grip.ownerDocument;
  doc.dispatchEvent(new doc.defaultView.Event('super-extension:panel-selected'));
  assert.match(f.feedback.querySelector('[role=alert]').textContent,/Não foi possível salvar/);
  f.english();
  assert.match(f.feedback.textContent,/Try again/i);
  fail = false;
  f.feedback.querySelector('button').click();
  await settle();
  assert.deepEqual(f.saved, [480,520]);
  assert.equal(f.grip.ownerDocument.activeElement, f.grip);
  assert.equal(f.feedback.querySelector('[data-state=success]'), null);
  doc.dispatchEvent(new doc.defaultView.Event('super-extension:panel-selected'));
  assert.equal(f.feedback.textContent, '');
});

test('uma leitura de altura repetida não sobrescreve a alteração mais recente', async t => {
  let release;
  const pending = new Promise(resolve => {release = resolve;});
  let reads = 0;
  const f = await resizeFixture(t, {async get() {
    if (!reads++) throw Error('read');
    await pending;
    return {popupHeight:470};
  }});
  assert.match(f.feedback.querySelector('[role=alert]').textContent,/altura/i);
  f.feedback.querySelector('button').click();
  f.key('Home');
  release();
  await settle();
  assert.equal(f.height(),'360px');
  assert.deepEqual(f.saved,[360]);
});
