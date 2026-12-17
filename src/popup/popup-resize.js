"use strict";
(() => {
  const MIN = 360, MAX = 600, DEFAULT = 580;
  const grip = document.getElementById("popupResize");
  if (new URLSearchParams(location.search).get("view") === "sidepanel") {
    document.documentElement.classList.add("side-panel");
    grip.hidden = true;
    return;
  }
  const feedback = document.getElementById("popupHeightSave");
  let height = DEFAULT;
  let drag = null;
  let changed = false;
  let notice, dismiss;
  function render() {
    if (!notice) return;
    const {kind, key, retry} = notice;
    const text = key === "uiPopupHeightReadFailed" ? SuperI18n.t(key)
      : SuperI18n.t("uiAdjustpopupheight48122") + " · " + SuperI18n.t(key);
    SuperAsyncState.renderAsyncState(feedback, {
      kind, text, retry: retry ? SuperI18n.t("uiModulesRetry") : ""
    }, () => {
      grip.focus({preventScroll:true});
      retry();
    });
  }
  function show(next) {
    clearTimeout(dismiss);
    notice = next;
    if (!notice) return feedback.replaceChildren();
    render();
    if (notice.kind === "success") dismiss = setTimeout(() => show(null), 3000);
  }
  SuperI18n.watch(render);
  function dismissSuccess() {
    if (notice?.kind === "success") show(null);
  }
  document.addEventListener("super-extension:panel-selected", dismissSuccess);
  document.addEventListener("change", dismissSuccess);
  const queue = SuperAutoSave.createAutoSave({
    write: value => chrome.storage.local.set({popupHeight:value}),
    onState({saving, error}) {
      if (saving) show({kind:"loading", key:"uiPopupSaving"});
      else if (error) show({kind:"error", key:"uiPopupSaveFailed", retry:queue.retry});
      else show({kind:"success", key:"uiSavedautomatically299aa"});
    }
  });
  function apply(value) {
    height = Math.max(MIN, Math.min(MAX, Math.round(value)));
    document.documentElement.style.setProperty("--popup-height", `${height}px`);
    grip.setAttribute("aria-valuenow", String(height));
    grip.setAttribute("aria-valuetext", `${height} pixels`);
  }
  function save() {
    queue.set(height);
  }
  async function restore() {
    try {
      const {popupHeight} = await chrome.storage.local.get({popupHeight:DEFAULT});
      if (!changed) apply(Number.isFinite(popupHeight) ? popupHeight : DEFAULT);
    } catch {
      if (!changed) show({kind:"error", key:"uiPopupHeightReadFailed", retry:() => {
        show(null);
        void restore();
      }});
    }
  }
  void restore();
  grip.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    changed = true;
    drag = {id:event.pointerId, y:event.screenY, height};
    grip.setPointerCapture(event.pointerId);
    document.body.classList.add("resizing");
  });
  grip.addEventListener("pointermove", event => {
    if (drag?.id === event.pointerId) apply(drag.height + event.screenY - drag.y);
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    document.body.classList.remove("resizing");
    if (grip.hasPointerCapture(event.pointerId)) grip.releasePointerCapture(event.pointerId);
    save();
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(name, finish);
  grip.addEventListener("keydown", event => {
    const values = {ArrowUp:height - 20, ArrowDown:height + 20, Home:MIN, End:MAX};
    if (!(event.key in values)) return;
    event.preventDefault();
    changed = true;
    apply(values[event.key]);
    save();
  });
  grip.addEventListener("dblclick", () => {
    changed = true;
    apply(DEFAULT);
    save();
  });
})();
