/* Shared editable domain list. Adapters own persistence and removal behavior. */
(function (root) {
  "use strict";
  const lists = new WeakMap();
  const ui = () => typeof module !== "undefined" ? require("./dom.cjs") : root.SuperUi;

  function createRow(doc, domain) {
    const row = doc.createElement("li");
    const text = doc.createElement("span");
    text.append(doc.createTextNode(domain));
    const remove = ui().create("button", {className: "ui-button-compact ui-button-danger"}, "×", doc);
    row.append(text, remove);
    const entry = {row, text, remove, domain};
    remove.addEventListener("click", () => entry.options.onRemove?.(domain, remove));
    return entry;
  }

  function label(control, value) {
    if (control.getAttribute("aria-label") !== value) control.setAttribute("aria-label", value);
  }

  function updateRow(entry, item, options) {
    // An adapter can identify a fixed set of translated labels and choices.
    const sameLabels = options.labelRevision !== undefined &&
      options.labelRevision === entry.options?.labelRevision;
    entry.options = options;
    const {row, text, remove} = entry;
    const disabled = Boolean(options.disabled);
    if (item.detail) {
      if (!text.lastElementChild) text.append(row.ownerDocument.createElement("small"));
      if (text.lastElementChild.textContent !== item.detail) text.lastElementChild.textContent = item.detail;
    } else text.lastElementChild?.remove();
    if (!sameLabels) label(remove, options.removeLabel(item.domain));
    if (remove.disabled !== disabled) remove.disabled = disabled;
    if (options.action) {
      if (remove.dataset.action !== options.action) remove.dataset.action = options.action;
      if (remove.dataset.domain !== item.domain) remove.dataset.domain = item.domain;
    } else if (remove.hasAttribute("data-action")) {
      delete remove.dataset.action;
      delete remove.dataset.domain;
    }
    if (!item.choices) {
      entry.select?.remove();
      entry.select = undefined;
      return;
    }
    const reuseChoices = sameLabels && entry.select;
    if (!entry.select) {
      const select = entry.select = ui().create("control", {as:"select", className:"ui-domain-choice"}, [], row.ownerDocument);
      select.addEventListener("change", () => entry.options.onChoice(entry.domain, select.value));
      row.insertBefore(select, remove);
    }
    const {select} = entry;
    if (!reuseChoices) {
      label(select, options.choiceLabel(item.domain));
      item.choices.forEach((choice, index) => {
        if (!select.options[index]) select.append(row.ownerDocument.createElement("option"));
        const option = select.options[index];
        if (option.value !== choice.value) option.value = choice.value;
        if (option.textContent !== choice.label) option.textContent = choice.label;
      });
      while (select.options.length > item.choices.length) select.lastChild.remove();
    }
    if (select.value !== item.value) select.value = item.value;
    if (select.disabled !== disabled) select.disabled = disabled;
  }

  function renderDomainList(list, items, options) {
    const doc = list.ownerDocument;
    const scroll = list.scrollTop;
    const active = options.previousFocus || doc.activeElement;
    const focused = list.contains(active) ? active : null;
    const previous = lists.get(list);
    const rows = previous && previous.context === options.context ? previous.rows : new Map();
    if (!previous) list.classList.add("ui-domain-list");
    const next = new Map();
    const fallbackIndex = focused ? Array.prototype.indexOf.call(list.children, focused.closest("li")) : -1;
    for (const item of items) {
      const entry = rows.get(item.domain) || createRow(doc, item.domain);
      updateRow(entry, item, options);
      next.set(item.domain, entry);
    }
    if (rows !== previous?.rows) list.replaceChildren();
    else for (const [domain, entry] of rows) if (!next.has(domain)) entry.row.remove();
    let cursor = list.firstChild;
    for (const {row} of next.values()) {
      if (row !== cursor) list.insertBefore(row, cursor);
      cursor = row.nextSibling;
    }
    lists.set(list, {context:options.context, rows:next});
    if (focused && doc.activeElement !== focused) {
      const neighbor = list.children[Math.min(fallbackIndex, next.size - 1)];
      const target = list.contains(focused) ? focused :
        neighbor?.querySelector(focused.localName) || neighbor?.querySelector("button") || options.fallback;
      target?.focus({preventScroll:true});
    }
    if (list.scrollTop !== scroll) list.scrollTop = scroll;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = {renderDomainList};
  else root.SuperDomainList = {renderDomainList};
})(globalThis);
