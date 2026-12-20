const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { JSDOM } = require('jsdom');
const ts = require('typescript');
const { renderUi } = require('../ui/render.cjs');
const { catalog } = require('../ui/render.cjs');
const { createUi } = require('../ui/dom.cjs');
const { buildUi } = require('../scripts/build-ui.cjs');
const root = path.resolve(__dirname, '..');

test('DOM components render untrusted labels as text and preserve native listeners', () => {
  const dom = new JSDOM('<main></main>'); let clicked = 0;
  const button = createUi(dom.window.document, catalog, 'button', { attrs: { 'aria-label': 'Remove domain' }, on: { click: () => clicked++ } }, '<img src=x onerror=alert(1)>');
  dom.window.document.querySelector('main').append(button); button.click();
  assert.equal(clicked, 1); assert.equal(button.type, 'button'); assert.equal(button.querySelector('img'), null);
  assert.equal(button.textContent, '<img src=x onerror=alert(1)>');
  const select = createUi(dom.window.document, catalog, 'control', { as: 'select', attrs: { disabled: true } });
  assert.equal(select.disabled, true); assert.equal(select.getAttribute('type'), null);
  dom.window.close();
});

test('native components keep form semantics, associations, state and escaped content', () => {
  const dom = new JSDOM(renderUi(`<ui-form id="connection"><ui-field for="secret">API key</ui-field>
    <ui-control id="secret" type="password" value="&lt;script&gt;" required />
    <ui-actions><ui-button disabled data-action="retry">Retry</ui-button><ui-button type="submit">Save</ui-button></ui-actions>
    <ui-notice role="alert" hidden>Error</ui-notice><ui-card as="fieldset"><legend>Options</legend></ui-card>
    <ui-control as="select"><option value="pt-BR">Português</option></ui-control></ui-form>`));
  const d = dom.window.document;
  assert.equal(d.querySelector('label').control, d.getElementById('secret'));
  assert.equal(d.getElementById('secret').value, '<script>');
  assert.equal(d.querySelector('[data-action]').type, 'button');
  assert.equal(d.querySelector('[data-action]').disabled, true);
  assert.equal(d.querySelector('[type="submit"]').form.id, 'connection');
  assert.equal(d.querySelector('[role="alert"]').hidden, true);
  assert.ok(d.querySelector('fieldset.ui-card'));
  assert.ok(d.querySelector('select.ui-control'));
  assert.equal(d.querySelector('script'), null);
  dom.window.close();
});

test('component expansion rejects unknown, unbalanced and invalid tag variants', () => {
  assert.throws(() => renderUi('<ui-unknown />'), /Unknown/);
  assert.throws(() => renderUi('<ui-card></ui-field>'), /Unbalanced/);
  assert.throws(() => renderUi('<ui-card>'), /Unclosed/);
  assert.throws(() => renderUi('<ui-button as="script">bad</ui-button>'), /Invalid tag/);
});

test('installed static pages match their templates and contain only native elements', () => {
  buildUi(true);
  for (const file of ['popup.html', 'options.html', 'spare-tab.html', 'newtab/index.html']) {
    const d = new JSDOM(fs.readFileSync(path.join(root, file), 'utf8')).window.document;
    assert.equal([...d.querySelectorAll('*')].filter(el => el.localName.startsWith('ui-')).length, 0);
    const ids = [...d.querySelectorAll('[id]')].map(el => el.id);
    assert.equal(new Set(ids).size, ids.length, 'component expansion must preserve unique identifiers');
    if (file === 'popup.html' || file === 'options.html') {
      for (const id of ['clearNow', 'enabled', 'theme', 'language', 'vpnPanel', 'syncApp', 'domainForm', 'autoplayForm']) assert.ok(d.getElementById(id), id);
      assert.equal(d.getElementById('domainInput').form.id, 'domainForm');
      assert.equal(d.querySelector('#domainForm [data-domain-add]').type, 'button');
      assert.equal(d.querySelector('#cleanupSubmenu button').type, 'button');
    }
    d.defaultView.close();
  }
});

test('Vue 3 native adapter preserves slots, events, refs and controlled input/select values', async () => {
  const f = require('./helpers/vue.cjs')();
  let app;
  try {
    app = f.mount({
      data: () => ({ value: 'initial', locale: 'en', clicks: 0 }),
      render() {
        const {h,resolveComponent} = f.Vue;
        return h(resolveComponent('UiForm'), {onSubmit:event=>event.preventDefault()}, {default:()=>[
          h(resolveComponent('UiField'), {for:'draft'}, {default:()=>['Draft']}),
          h(resolveComponent('UiControl'), {id:'draft',type:'text',value:this.value,onInput:event=>{this.value=event.target.value;}}),
          h(resolveComponent('UiControl'), {as:'select',value:this.locale,onChange:event=>{this.locale=event.target.value;}}, {default:()=>[h('option',{value:'en'},'English'),h('option',{value:'pt-BR'},'Português')]}),
          h(resolveComponent('UiButton'), {ref:'action',onClick:()=>this.clicks++}, {default:()=>['Apply']}),
        ]});
      },
    });
    const d=f.w.document,input=d.querySelector('input'),select=d.querySelector('select');
    assert.equal(d.querySelector('label').control,input); assert.equal(input.value,'initial');
    input.value='changed';input.dispatchEvent(new f.w.Event('input',{bubbles:true}));
    select.value='pt-BR';select.dispatchEvent(new f.w.Event('change',{bubbles:true}));
    app.$refs.action.$el.click();await f.Vue.nextTick();
    assert.equal(app.value,'changed');assert.equal(app.locale,'pt-BR');assert.equal(app.clicks,1);
    assert.equal(app.$refs.action.$el.type,'button');
  }finally{f.close();}
});

test('switch semantics match for static markup, dynamic DOM and the popup runtime', () => {
  const dom = new JSDOM(renderUi('<ui-toggle><ui-switch checked disabled /></ui-toggle>'), {runScripts:'outside-only'});
  try {
    const w = dom.window, doc = w.document;
    w.eval(fs.readFileSync(path.join(root, 'ui.js'), 'utf8'));
    const props = {attrs:{checked:true,disabled:true}};
    for (const input of [doc.querySelector('input'), createUi(doc, catalog, 'switch', props), w.SuperUi.create('switch',props)]) {
      assert.equal(input.type, 'checkbox');
      assert.equal(input.className, 'ui-switch');
      assert.equal(input.getAttribute('role'), 'switch');
      assert.ok(input.checked && input.disabled);
    }
    assert.equal(w.SuperUi.create('control',{attrs:{type:'password'}}).type, 'password');
  } finally {dom.window.close();}
});

test('only validation and persistence errors display save feedback', () => {
  const {savePresentation} = require('../ui/async-state.js');
  const view = savePresentation;
  assert.deepEqual(view({invalid:'Missing',error:'Oops'}), {text:'Missing',role:'alert',retry:false});
  assert.deepEqual(view({error:'Oops'}), {text:'Oops',role:'alert',retry:true});
  assert.deepEqual(view({saving:true,error:'Oops',saved:true}), {text:'',role:'status',retry:false});
  assert.equal(view({saved:true,dirty:true}).text, '');
  assert.equal(view({saved:true}).text, '');
});

test('component check flags copied primitives while allowing specialized native controls and variants', () => {
  const {inspect} = require('../scripts/check-ui-components.cjs');
  for (const [file, tag] of [['view.tsx','<button onClick={() => go()} className="ui-button" />'],
    ['view.vue','<input type="file">'], ['view.tsx','<button />'], ['view.js','<fieldset disabled>'],
    ['popup.html','<input type="checkbox" role="switch">'], ['view.vue','<UiCard class="extra ui-card">'],
    ['view.js','<ui-control class="ui-control" />']]) {
    assert.equal(inspect(file, tag).length, 1, file);
  }
  assert.deepEqual(inspect('view.tsx','<UiButton className="ui-button-danger" />'), []);
  assert.deepEqual(inspect('view.vue','<input type="file" hidden>'), []);
  assert.deepEqual(inspect('view.js','<ui-toggle><ui-switch /></ui-toggle>'), []);
});
