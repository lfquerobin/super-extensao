const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const {renderDomainList} = require("../ui/domain-list.js");

test("shared domain list bounds large collections and routes removal without rendering HTML", () => {
  const dom = new JSDOM('<ul></ul>');
  try {
    const doc = dom.window.document, list = doc.querySelector('ul'), calls = [];
    const style = doc.createElement('style');
    style.textContent = fs.readFileSync(path.join(__dirname, '../ui-components.css'), 'utf8'); doc.head.append(style);
    const items = [{domain: '<img src=x>', detail: 'Include subdomains'}, ...Array.from({length: 100}, (_, i) => ({domain: `site${i}.example`}))];
    renderDomainList(list, items, {removeLabel: domain => 'Remove ' + domain, onRemove: domain => calls.push(domain)});
    assert.equal(dom.window.getComputedStyle(list).maxHeight, '210px');
    assert.equal(dom.window.getComputedStyle(list).overflowY, 'auto');
    assert.equal(list.querySelector('img'), null);
    assert.equal(list.querySelector('small').textContent, 'Include subdomains');
    list.querySelector('button').click();
    assert.deepEqual(calls, ['<img src=x>']);
    renderDomainList(list, items, {removeLabel: domain => 'Remove ' + domain, disabled: true, onRemove: domain => calls.push(domain)});
    list.querySelector('button').click();
    assert.equal(calls.length, 1);
  } finally {dom.window.close();}
});

test("reuses controls, refreshes text and callbacks and isolates contexts", t => {
  const dom = new JSDOM("<ul></ul>");
  t.after(() => dom.window.close());
  const doc = dom.window.document, list = doc.querySelector("ul"), calls = [];
  const draw = (lang, disabled = false, context = "a") => renderDomainList(list, ["a.test","b.test"].map(domain => ({
    domain, detail: lang === "en" ? "<b>domain</b>" : "", value: lang,
    choices: ["en","pt"].map(value => ({value, label:lang + value})),
  })), {
    context, disabled, removeLabel: domain => lang + domain, choiceLabel: domain => lang + domain,
    onChoice: (domain, value) => calls.push([lang,domain,value]),
    onRemove: domain => calls.push([lang,domain]),
  });
  draw("pt");
  const row = list.firstChild, select = row.querySelector("select"), remove = row.querySelector("button");
  list.scrollTop = 60;
  select.focus();
  draw("en");
  assert.equal(doc.activeElement, select);
  assert.equal(list.scrollTop, 60);
  assert.equal(row.querySelector("small").textContent,"<b>domain</b>");
  assert.equal(select.value,"en");
  assert.equal(select.options[0].textContent,"enen");
  assert.equal(select.getAttribute("aria-label"),"ena.test");
  draw("en",true);
  assert.ok(select.disabled && remove.disabled);
  draw("en");
  select.dispatchEvent(new dom.window.Event("change"));
  remove.click();
  assert.deepEqual(calls,[["en","a.test","en"],["en","a.test"]]);
  draw("pt");
  assert.equal(row.querySelector("small"),null);
  draw("pt",false,"b");
  assert.notEqual(list.firstChild,row);
});
