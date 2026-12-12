"use strict";

(() => {
  function preference(area, key, defaultValue, normalize) {
    let writes = Promise.resolve();
    const subscribers = new Set();
    const get = async () => {
      const values = await chrome.storage[area].get({[key]: defaultValue});
      return normalize(values[key]);
    };

    function watch(callback) {
      let active = true;
      let receivedChange = false;
      let previous;
      function publish(value) {
        if (!active || value === previous) return;
        previous = value;
        callback(value);
      }
      function onChanged(changes, changedArea) {
        if (changedArea !== area || !changes[key]) return;
        receivedChange = true;
        publish(normalize(changes[key].newValue));
      }
      const applied = value => { receivedChange = true; publish(value); };
      subscribers.add(applied);
      chrome.storage.onChanged.addListener(onChanged);
      get().catch(error => {
        console.error("Could not read preference", key, error);
        return defaultValue;
      }).then(value => {
        if (!receivedChange) publish(value);
      });
      return () => {
        active = false;
        subscribers.delete(applied);
        chrome.storage.onChanged.removeListener(onChanged);
      };
    }

    return Object.freeze({
      defaultValue, get, normalize, watch,
      set(value) {
        const selected = normalize(value);
        const result = writes.then(async () => {
          await chrome.storage[area].set({[key]: selected});
          // A no-op write need not trigger onChanged. Apply locally before resolving.
          for (const publish of subscribers) publish(selected);
        });
        writes = result.catch(() => {});
        return result;
      }
    });
  }

  const theme = preference("local", "theme", "dark", value => {
    if (value === "light") return "light";
    if (value === "system" || value === "auto") return "system";
    return "dark";
  });
  const locale = preference("sync", "tabliss/config/locale", "pt-BR", value =>
    typeof value === "string" && /^en(?:[-_]|$)/i.test(value) ? "en" : "pt-BR"
  );

  function watchTheme(callback) {
    const system = matchMedia("(prefers-color-scheme: dark)");
    let selected = theme.defaultValue;
    const apply = () => callback(selected, selected === "system" ? (system.matches ? "dark" : "light") : selected);
    const unsubscribe = theme.watch(value => {
      selected = value;
      apply();
    });
    const onSystemChange = () => {
      if (selected === "system") apply();
    };
    system.addEventListener("change", onSystemChange);
    return () => {
      unsubscribe();
      system.removeEventListener("change", onSystemChange);
    };
  }

  // Use the same theme attribute on standalone pages and embedded modules.
  // Returning the subscription lets each view dispose its listeners on teardown.
  function bindTheme(element, onChange = () => {}) {
    return watchTheme((selected, resolved) => {
      element.dataset.superTheme = resolved;
      onChange(selected, resolved);
    });
  }

  globalThis.SuperPreferences = Object.freeze({theme, locale, watchTheme, bindTheme});
})();
