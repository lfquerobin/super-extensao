/* Shared explicit confirmation. Dismissal and page teardown always cancel. */
(function (root) {
  const active = new WeakMap();
  let sequence = 0;
  function confirmAction(doc, message, options = {}) {
    if (active.has(doc)) return Promise.resolve(false);
    const english = (options.locale || doc.documentElement.lang) === "en";
    const {create} = typeof module !== "undefined" ? require("./dom.cjs") : root.SuperUi;
    const {openModal} = typeof module !== "undefined" ? require("./modal.js") : root.SuperModal;
    const dialog = doc.createElement("dialog");
    dialog.className = "ui-confirmation";
    dialog.setAttribute("role", "alertdialog");
    const title = doc.createElement("h2"), text = doc.createElement("p"), actions = create("actions", {}, [], doc);
    title.id = `ui-confirmation-${++sequence}`;
    title.textContent = options.title || (english ? "Confirm action" : "Confirmar ação");
    dialog.setAttribute("aria-labelledby", title.id);
    text.id = `${title.id}-message`; text.textContent = message;
    dialog.setAttribute("aria-describedby", text.id);
    const cancel = create("button", {className: "ui-button-secondary"}, [], doc);
    const confirm = create("button", {className: "ui-button-danger"}, [], doc);
    cancel.textContent = options.cancelLabel || (english ? "Cancel" : "Cancelar");
    confirm.textContent = options.confirmLabel || (english ? "Confirm" : "Confirmar");
    cancel.dataset.confirm = "cancel"; confirm.dataset.confirm = "accept";
    if (options.cancelAction) cancel.dataset.action = options.cancelAction;
    if (options.confirmAction) confirm.dataset.action = options.confirmAction;
    dialog.append(title, text);
    for (const section of options.details || []) {
      const details = doc.createElement("details");
      const summary = doc.createElement("summary");
      summary.textContent = section.summary;
      const list = doc.createElement("ul");
      list.tabIndex = 0;
      list.setAttribute("aria-label", section.summary);
      for (const item of section.items) {
        const row = doc.createElement("li");
        row.textContent = item;
        list.append(row);
      }
      details.append(summary, list);
      dialog.append(details);
    }
    actions.append(cancel, confirm);
    dialog.append(actions);
    return new Promise(resolve => {
      let dispose;
      const settle = accepted => {
        if (active.get(doc) !== settle) return;
        active.delete(doc);
        doc.defaultView?.removeEventListener("pagehide", dismiss);
        doc.defaultView?.removeEventListener("unload", dismiss);
        dispose?.();
        dialog.remove();
        resolve(accepted);
      };
      const dismiss = () => settle(false);
      active.set(doc, settle);
      cancel.addEventListener("click", dismiss);
      confirm.addEventListener("click", () => settle(true));
      dialog.addEventListener("close", dismiss);
      doc.defaultView?.addEventListener("pagehide", dismiss);
      doc.defaultView?.addEventListener("unload", dismiss);
      doc.body.append(dialog);
      try {
        dispose = openModal(dialog, dismiss, cancel);
      } catch {settle(false);}
    });
  }
  function cancelConfirmation(doc) {active.get(doc)?.(false);}
  const api = {confirmAction, cancelConfirmation};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SuperConfirmation = api;
})(globalThis);
