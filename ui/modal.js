/* Native dialog lifecycle shared by Vue and React. No application actions. */
(function(root) {
  function available(node) {
    if (node.matches(':disabled,input[type="hidden"]') ||
        node.closest('[hidden],[inert],details:not([open]) > :not(summary)')) return false;
    // A conditional pane may still be mounted while CSS hides its controls.
    if (node.checkVisibility) return node.checkVisibility({visibilityProperty: true});
    for (let current = node; current; current = current.parentElement) {
      const style = current.ownerDocument.defaultView.getComputedStyle(current);
      if (style.display === "none" || style.visibility === "hidden") return false;
    }
    return true;
  }
  function tabStops(dialog) {
    const items = [...dialog.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex],[contenteditable="true"]')]
      .filter(node => node.tabIndex >= 0 && available(node));
    // A selected radio group occupies one stop, even in a long folder tree.
    const checked = items.filter(node => node.type === "radio" && node.checked && node.name);
    return items.filter(node => node.type !== "radio" || node.checked ||
      !checked.some(other => other.name === node.name && other.form === node.form));
  }
  function openModal(dialog, onDismiss, initialFocus) {
    const doc = dialog.ownerDocument, previous = doc.activeElement;
    let disposed = false;
    const dismiss = event => {event?.preventDefault(); event?.stopPropagation(); if (!disposed) onDismiss();};
    const key = event => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") return dismiss(event);
      if (event.key !== "Tab") return;
      const items = tabStops(dialog);
      const first = items[0] || dialog, last = items[items.length-1] || dialog;
      const atContainer = doc.activeElement === dialog || !dialog.contains(doc.activeElement);
      if (atContainer || doc.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const backdrop = event => {if (event.target === dialog) {const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dismiss(event);}};
    dialog.addEventListener("cancel", dismiss); dialog.addEventListener("keydown", key); dialog.addEventListener("click", backdrop);
    dialog.setAttribute("aria-modal", "true"); dialog.tabIndex = -1;
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.open = true;
    const target = initialFocus && dialog.contains(initialFocus) && available(initialFocus) ? initialFocus : tabStops(dialog)[0];
    (target || dialog).focus();
    return () => {
      if (disposed) return; disposed = true;
      dialog.removeEventListener("cancel", dismiss); dialog.removeEventListener("keydown", key); dialog.removeEventListener("click", backdrop);
      if (typeof dialog.close === "function" && dialog.open) dialog.close(); else dialog.open = false;
      if (previous?.isConnected) previous.focus({preventScroll: true});
    };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = {openModal};
  else root.SuperModal = {openModal};
})(globalThis);
