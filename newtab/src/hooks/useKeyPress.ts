import React from "react";

export function useKeyPress(run: false | ((event: KeyboardEvent) => void), keys: string[], ignoreTyping = true) {
  React.useEffect(() => {
    if (!run) return;
    function handle(event: KeyboardEvent) {
      if (!run || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!keys.includes(event.key) || document.querySelector("dialog[open]")) return;
      const element = event.target;
      if (ignoreTyping && element instanceof Element &&
        element.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
      run(event);
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [keys, run, ignoreTyping]);
}
