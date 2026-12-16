/* Shared loading, failure, empty and retry presentation. No IO. */
(function (root) {
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  function statePresentation(kind) {
    return {className: `ui-async-state ui-notice${["error", "warning", "success"].includes(kind) ? " ui-notice-" + kind : ""}`, role: kind === "error" ? "alert" : "status", busy: kind === "loading"};
  }
  function progressValue(value) {return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined;}
  // Validation errors need a changed value. Only a failed write can be retried.
  function savePresentation({saving, error, invalid, saved, dirty}, labels) {
    if (invalid) return {text: invalid, role: "alert", retry: false};
    if (saving) return {text: labels.saving, role: "status", retry: false};
    if (error) return {text: error, role: "alert", retry: true};
    return {text: saved && !dirty ? labels.saved : labels.idle, role: "status", retry: false};
  }
  function applyStatePresentation(host, kind = "") {
    const state = statePresentation(kind);
    host.classList.remove("ui-notice-error", "ui-notice-warning", "ui-notice-success");
    host.classList.add(...state.className.split(" "));
    // Rely on the role's live priority. An old polite override would silence
    // the urgent transition to alert. Explicitly muted regions stay muted.
    if (host.hasAttribute("aria-live") && host.getAttribute("aria-live") !== "off") host.removeAttribute("aria-live");
    host.setAttribute("role", state.role);
    host.setAttribute("aria-atomic", "true");
    host.setAttribute("aria-busy", String(state.busy));
    host.dataset.state = kind;
  }
  function asyncStateMarkup({kind = "", text = "", detail = "", retry = "", action = "retry", disabled = false, progress} = {}) {
    if (!kind) return "";
    const state = statePresentation(kind), value = progressValue(progress);
    return `<div class="${state.className}" role="${state.role}" aria-atomic="true" aria-busy="${state.busy}" data-state="${escape(kind)}"><p>${escape(text)}</p>${detail ? `<p>${escape(detail)}</p>` : ""}${progress !== undefined ? `<progress class="ui-progress" max="100" ${value !== undefined ? `value="${value}"` : ""} aria-label="${escape(text)}"></progress>` : ""}${retry ? `<button type="button" class="ui-button ui-button-secondary" data-action="${escape(action)}" ${disabled ? "disabled" : ""}>${escape(retry)}</button>` : ""}</div>`;
  }
  function renderAsyncState(host, state, onRetry) {
    const previous = host.querySelector("button");
    const retryFocused = previous && previous === host.ownerDocument.activeElement;
    host.innerHTML = asyncStateMarkup(state);
    const retry = host.querySelector("button");
    if (onRetry) retry?.addEventListener("click", event => {event.stopPropagation(); onRetry(event);});
    if (retryFocused && retry && !retry.disabled) retry.focus();
  }
  const api = {asyncStateMarkup, renderAsyncState, escape, statePresentation, savePresentation, progressValue, applyStatePresentation};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SuperAsyncState = api;
})(globalThis);
