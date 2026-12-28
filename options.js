"use strict";
(() => {
  const input = $("settingsSearch");
  const results = $("searchResults");
  const list = $("settingsMatches");
  const main = results.parentElement;
  const fold = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const alias = {
    cleanup:"uiCleanupSearchTerms", exceptions:"uiDomainSearchTerms",
    history:"uiDomainSearchTerms", cache:"uiDomainSearchTerms", "local-storage":"uiDomainSearchTerms",
    vpn:"uiVpnSearchTerms", sync:"uiSyncSearchTerms"
  };
  function destinations() {
    // Only static labels are indexed. Profile names, domains and form values stay private.
    const entries = [];
    for (const tab of NAV_TABS) {
      const button = $("tab-" + tab);
      const cleanup = CLEANUP_TABS.includes(tab);
      if (button.hidden || (cleanup && $("section-cleanup").hidden)) continue;
      const section = (cleanup ? $("section-cleanup").textContent + " · " : "") + (button.title || button.textContent);
      const panel = $("panel-" + tab);
      const title = panel.querySelector(".section-heading .ui-title")?.textContent || section;
      entries.push({tab, section, title, target:button, keywords:alias[tab] ? SuperI18n.t(alias[tab]) : ""});
      if (tab === "sync" || tab === "vpn") continue;
      for (const target of panel.querySelectorAll(".ui-switch,select[id],input[id].ui-control")) {
        const label = target.labels?.[0];
        const name = label?.querySelector("span[data-i18n]")?.textContent ||
          label?.firstElementChild?.firstChild?.textContent || label?.firstChild?.textContent ||
          target.getAttribute("aria-label");
        if (name?.trim() && !target.closest("[hidden]:not(section)")) {
          const keywords = target.id === "toolbarView" ? target.textContent : "";
          entries.push({tab, section, title:name.trim(), target, keywords});
        }
      }
    }
    for (const id of ["theme", "language"]) {
      entries.push({section:SuperI18n.t("uiFullSettings"),title:$(id).labels[0].querySelector("span").textContent,target:$(id)});
    }
    return entries;
  }
  let previousScroll = 0;
  function clear() {
    input.value = "";
    if (results.hidden) return;
    results.hidden = true;
    document.body.classList.remove("searching");
    list.replaceChildren();
    main.scrollTop = previousScroll;
  }
  function choose({tab,target}) {
    clear();
    if (tab) activateTab(tab);
    // Keep the disabled setting and its explanation in view without enabling it.
    let focus = target;
    if (target.matches(":disabled")) {
      focus = target.labels?.[0] || (tab ? $("tab-" + tab) : input);
      if (focus.tagName === "LABEL" && !focus.hasAttribute("tabindex")) {
        focus.tabIndex = -1;
        focus.addEventListener("blur", () => focus.removeAttribute("tabindex"), {once:true});
      }
    }
    focus.focus({preventScroll:true});
    focus.scrollIntoView?.({block:"nearest"});
  }
  function search() {
    const query = fold(input.value.trim());
    if (!query) return clear();
    if (results.hidden) previousScroll = main.scrollTop;
    const terms = query.split(/\s+/);
    const preferred = [], other = [];
    for (const entry of destinations()) {
      const {title, section, keywords = ""} = entry;
      const haystack = fold([title, section, keywords].join(" "));
      if (terms.every(part => haystack.includes(part))) {
        (fold(title).startsWith(query) ? preferred : other).push(entry);
      }
    }
    const matches = preferred.concat(other);
    $("resultsTitle").textContent = SuperI18n.t(!matches.length ? "uiSettingsNoMatch" :
      matches.length === 1 ? "uiSettingsOne" : "uiSettingsMany", {count:matches.length});
    list.replaceChildren(...matches.map(item => {
      const context = document.createElement("small");
      context.textContent = item.title === item.section ? "→" : item.section;
      return SuperUi.create("button", {on:{click:() => choose(item)}}, [item.title, context]);
    }));
    results.hidden = false;
    document.body.classList.add("searching");
    main.scrollTop = 0;
  }
  input.addEventListener("input", search);
  document.addEventListener("super-extension:panel-selected", clear);
  document.addEventListener("keydown", event => {
    if (event.isComposing || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      input.focus();
      input.select();
      return;
    }
    if (results.hidden || (event.target !== input && !list.contains(event.target))) return;
    if (event.key === "Escape") {
      event.preventDefault();
      clear();
      input.focus();
    } else if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      list.firstElementChild?.click();
    } else if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const controls = [input,...list.children];
      const step = event.key === "ArrowUp" ? -1 : 1;
      controls[(controls.indexOf(event.target)+step+controls.length)%controls.length].focus();
    }
  });
  function localize() {
    document.title = SuperI18n.t("uiFullSettings") + " · Super Extensão";
    if (input.value) search();
  }
  SuperI18n.watch(localize);
  localize();
})();
