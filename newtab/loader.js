/* The dashboard bundle is never evaluated when the module is off. */
(() => {
  function script(src) {
    return new Promise((resolve,reject) => {
      const element = document.createElement('script');
      // Fetch together, execute in insertion order.
      element.async = false;
      element.src = src;
      element.onload = resolve;element.onerror = reject;document.head.append(element);
    });
  }
  // Mirror reader preferences, recents and progress for the MV3 worker.
  async function readerStorage() {
    const local = chrome.storage.local;
    if (!local) return;
    const recent = 'bm.github.recent';
    const allowed = key => /^bm\.github\.(?:style|recent|[\w-]+\/[\w.-]+:(?:stars|last|position:[^\0]{1,4096}))$/.test(key);
    const marker = 'bm.github.migrated';
    const changed = new Set();
    function mirror(key, value) {
      if (value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    }
    let loading = true;
    chrome.storage.onChanged.addListener((changes,area) => {
      if (area !== 'local') return;
      for (const [key,change] of Object.entries(changes)) if (allowed(key)) {
        if (loading) changed.add(key);
        try { mirror(key, change.newValue); } catch { console.warn('Reader storage unavailable'); }
      }
    });
    try {
      const keys = local.getKeys ? (await local.getKeys()).filter(allowed) : null;
      const values = await local.get(keys);
      const initial = {};
      for (const key of Object.keys(localStorage).filter(allowed)) {
        if (Object.hasOwn(values,key) || changed.has(key)) continue;
        if (localStorage.getItem(marker) && (key !== recent || localStorage.getItem(recent + '.migrated'))) mirror(key, undefined);
        else {
          try { initial[key] = JSON.parse(localStorage.getItem(key)); } catch { /* Ignore invalid legacy data. */ }
        }
      }
      for (const [key,value] of Object.entries(values)) if (allowed(key) && !changed.has(key)) mirror(key,value);
      if (Object.keys(initial).length) await local.set(initial);
      localStorage.setItem(marker,'1');
      localStorage.setItem(recent + '.migrated','1');
    } finally { loading = false; changed.clear(); }
  }
  async function load() {
    const button = document.getElementById('super-settings');
    button.addEventListener('click', () => chrome.runtime.openOptionsPage());
    const state = await SuperModules.read();
    if (!state.newtab) {
      document.body.style.margin = '0';
      document.documentElement.style.background = 'var(--bg)';
      const root = document.getElementById('root');
      root.style.cssText='min-height:100vh;background:var(--bg);color:var(--text)';
      document.documentElement.dataset.superTheme = 'dark';
      SuperPreferences.bindTheme(document.documentElement);
      return;
    }
    // Integration installs the normal settings button handler when enabled.
    const copy = button.cloneNode(true);button.replaceWith(copy);
    const styles = document.createElement('link');
    styles.rel = 'stylesheet';
    styles.href = 'main.css';
    document.head.insertBefore(styles, document.querySelector('link[href="integration.css"]'));
    window.superReaderReady = readerStorage().catch(() => console.warn('Reader storage unavailable'));
    await Promise.all(['polyfills.js', 'main.js', 'integration.js'].map(script));
  }
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'local' && changes[SuperModules.key('newtab')]) location.reload();
  });
  load().catch(() => {
    document.getElementById('root').textContent = 'Não foi possível carregar a Nova guia. Recarregue a página.';
  });
})();
