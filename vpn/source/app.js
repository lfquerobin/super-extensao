import {requiresSignIn} from "../engine/presentation";
import {validateGuard} from "../engine/guard-plan.cjs";
import {asyncStateMarkup} from "../../ui/async-state.js";
import {createAutoSave} from "../../ui/autosave.js";
import {normalizeBookmarkDomain} from "./bookmarks";
import {confirmAction, cancelConfirmation} from "../../ui/confirmation.js";
import {createServerViews} from "./screens/servers";
import {createConnectionView} from "./screens/connection";
import {bindActiveRoute} from "./activeRoute";
import {createFeaturesView} from "./screens/features";
import {createAccountView} from "./screens/account";
import { renderUi } from "../../ui/render.cjs";
/* SPDX-License-Identifier: GPL-3.0-only */
import { createBookmarkImporter } from "../../ui/bookmark-importer.js";
import { bindDomainEditor } from "../../ui/domain-editor.js";
import { renderDomainList } from "../../ui/domain-list.js";
import { messages } from "./messages";
import {
  pages,
  restorePage,
  countryName,
  normalizeDomain,
  domainRules,
  escapeHtml as e,
} from "./model";

export async function mountVpn(root, engine, preferences, browser = globalThis.chrome) {
  const hostNavigation = document.getElementById("vpnSubmenu");
  const model = {
    page: "connection",
    locale: await preferences.locale.get(),
    snapshot: { signedIn: false },
    loading: true,
    offline: window.navigator.onLine === false,
    incognitoAllowed: undefined,
    networkBlocked: false,
    needsLogin: false,
    connectionUncertain: false,
    serversLoading: false,
    serversError: "",
    busy: false,
    error: "",
    state: { state: "disconnected" },
    query: "",
    filter: "available",
    limits: {},
    draft: { enabled: false, mode: "exclude", value: [] },
    dirty: false,
    domain: "",
    subdomains: true,
    saved: false,
    splitSaving: false,
    splitError: false,
    featureEdits: new Map(),
  };
  let hydrated = false;
  let disposed = false,
    started = false,
    loadingPromise,
    stateRevision = 0,
    connectionTimer,
    scrollTimer,
    attemptTime = 0,
    initialScroll;
  const openCountries = new Set();
  let disposeDomainEditor;
  let bookmarkImporter;
  const t = (key) => messages[key]?.[model.locale] || messages[key]?.en || key;
  const activeRoute = bindActiveRoute(root, browser, t);
  const disabledAction = action => {
    if (model.busy || (model.serversLoading && action === "refresh")) return true;
    if (["fastest", "random", "connect", "recent"].includes(action))
      return model.needsLogin || model.serversLoading || model.serversError;
    return model.needsLogin && ["retry-fastest", "retry-connection"].includes(action);
  };
  const button = (label, action, extra = "", kind = "") =>
    `<ui-button type="button" class="vpn-button ${kind} ${kind === "vpn-primary" ? "ui-button-primary" : kind === "vpn-danger" ? "ui-button-danger" : ""}" data-action="${action}" ${disabledAction(action) ? "disabled" : ""} ${extra}>${e(label)}</ui-button>`;
  const presentError = (error) => {
    if (requiresSignIn(error)) {
      model.needsLogin = true;
      return "";
    }
    if (error?.httpStatus === 403) return t("accessDenied");
    return messages[error?.message]
      ? t(error.message)
      : error?.Error || error?.message || t("requestFailed");
  };
  const uncertainError = (error) =>
    /^Vpn(Storage|Worker|OperationPending)/.test(error?.message || "");
  const blockedError = (error) =>
    /^Vpn(Traffic(Blocked|Guard)|ConnectionTimedOut|NetworkPrediction)/.test(error?.message || "");
  const country = (code) => countryName(code, model.locale);
  const status = () =>
    model.connectionUncertain
      ? "unconfirmed"
      : ["connected", "connecting", "blocked"].includes(model.state.state)
        ? model.state.state
        : "disconnected";
  const active = () => status() !== "disconnected";
  const saveView = () =>
    engine
      .saveView({ page: model.page, scrollTop: root.scrollTop })
      .catch(() => {});
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const restoreRules = () => {
    model.draft = {
      enabled: true,
      mode: "exclude",
      value: [],
      ...clone(model.snapshot.split || {}),
    };
    model.dirty = false;
    model.saved = false;
    model.splitError = false;
  };
  // Each preference keeps its own last draft and retry. Serialize calls to the
  // shared bridge because each one returns a snapshot of all preferences.
  let featureQueue = Promise.resolve();
  function canEditFeature(key) {
    const config = model.snapshot.features?.[key];
    return key !== "preventWebrtcLeak" && model.snapshot.signedIn &&
      model.snapshot.featuresReady !== false && config?.available && config.controllable;
  }
  function editFeature(key, value) {
    if (!canEditFeature(key)) return;
    let edit = model.featureEdits.get(key);
    if (!edit) {
      edit = {};
      model.featureEdits.set(key, edit);
      const current = () => model.featureEdits.get(key) === edit;
      edit.save = createAutoSave({
        write(next) {
          const task = featureQueue.then(async () => {
            if (!current()) return;
            if (!canEditFeature(key)) throw Error("VpnFeatureUnavailable");
            const features = await engine.setToggle(key, next);
            if (current() && canEditFeature(key))
              model.snapshot.features = { ...model.snapshot.features, [key]: features[key] };
          });
          featureQueue = task.catch(() => {});
          return task;
        },
        onState(state) {
          if (!current() || disposed) return;
          edit.state = state;
          if (state.error) {
            model.connectionUncertain ||= uncertainError(state.error);
            model.networkBlocked ||= blockedError(state.error);
          }
          render();
        },
      });
    }
    edit.draft = value;
    void edit.save.set(value);
  }
  const flushFeatures = () => Promise.all([...model.featureEdits.values()].map(edit => edit.save.flush()));
  // A late completion from a signed-out session must neither update the new
  // account nor start another write from the old queue.
  function createRuleQueue() {
    const queue = createAutoSave({
      write: config => queue === autoSave ? engine.saveSplit(config) : undefined,
      onState(state) {
        if (queue !== autoSave) return;
        model.splitSaving = state.saving;
        if (state.value) model.snapshot.split = clone(state.value);
        model.dirty = JSON.stringify(model.draft) !== JSON.stringify(model.snapshot.split);
        model.splitError = state.error && (["VpnRoutingCapacity", "VpnInvalidRoutingRules"].includes(state.error.message)
          ? state.error.message : "saveFailed");
        model.saved = !state.saving && !state.error && !model.dirty;
        render();
      },
    });
    return queue;
  }
  let autoSave = createRuleQueue();
  function clearSessionEdits() {
    model.featureEdits.clear();
    autoSave = createRuleQueue();
    model.splitSaving = false;
    model.domain = "";
    model.subdomains = true;
    restoreRules();
    resetImporter();
  }
  const invalidSplit = () => model.draft.enabled && model.draft.mode === "include"
    && !domainRules(model.draft, "include").length;
  function saveRules() {
    model.dirty = true;
    model.saved = false;
    model.splitError = false;
    if (invalidSplit()) {
      render();
      return Promise.resolve();
    }
    return autoSave.set(model.draft);
  }
  const createImporter = () => createBookmarkImporter({
    browser, locale: () => model.locale, scope: () => model.draft.mode,
    disabled: () => disposed || model.busy || !model.snapshot.signedIn || !model.snapshot.splitControllable || model.snapshot.featuresReady === false,
    normalize: normalizeBookmarkDomain,
    existing: mode => domainRules(model.draft, mode).map(rule => rule.domain),
    async import(domains, mode) {
      const draft = model.draft;
      const before = JSON.stringify(draft);
      const value = draft.value.concat(domains.map(domain => ({domain, withSubDomains: model.subdomains, mode})));
      try {
        await validateGuard({...draft, value}, browser?.declarativeNetRequest);
      } catch (error) {
        throw Error(t(["VpnRoutingCapacity", "VpnInvalidRoutingRules"].includes(error.message) ? error.message : "saveFailed"));
      }
      if (disposed || model.draft !== draft || before !== JSON.stringify(draft)) throw Error(t("saveFailed"));
      model.draft.value = value;
      model.error = ""; return saveRules();
    },
  });
  bookmarkImporter = createImporter();
  const resetImporter = () => {bookmarkImporter.dispose(); bookmarkImporter = createImporter();};
  const {serverMarkup, serversStatus, listMarkup} = createServerViews({model, t, country, button, openCountries});
  const connectionMarkup = createConnectionView({model, t, status, active, country, button, serversStatus, listMarkup});
  const featuresMarkup = createFeaturesView({model, t, invalidSplit});
  const accountMarkup = createAccountView({model, t, button, hasLanguage: () => Boolean(document.getElementById("language"))});
  function navigationMarkup() {
    if (!model.snapshot.signedIn) return "";
    return `<ui-nav class="${hostNavigation ? "sub-nav ui-submenu" : "vpn-navigation"}" aria-label="VPN">${pages.map((page) => `<ui-tab data-action="navigate" data-page="${page}" class="${hostNavigation ? "tab " : ""}${model.page === page ? "active" : ""}" ${model.page === page ? 'aria-current="page"' : ""}>${e(t(page))}</ui-tab>`).join("")}</ui-nav>`;
  }
  function panelMarkup() {
    if (model.loading) return `<ui-empty as="p" role="status">${e(t("loading"))}</ui-empty>`;
    if (!model.snapshot.signedIn) return `<ui-card as="section" class="vpn-card vpn-welcome"><div class="vpn-shield" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z"/><path d="m8 12 3 3 5-6"/></svg></div><ui-title>${e(t("loginTitle"))}</ui-title><ui-note>${e(t(model.needsLogin ? "sessionRejected" : "loginHelp"))}</ui-note>${button(t(model.needsLogin ? "signInAgain" : "login"), "login", "", "vpn-primary")}${button(t("reloadLogin"), "refresh")}</ui-card>`;
    return { connection: connectionMarkup, servers: serverMarkup, features: featuresMarkup, account: accountMarkup }[model.page]();
  }
  function protectionMarkup() {
    if (!model.networkBlocked) return "";
    return `<ui-card as="section" class="vpn-card vpn-protection">
      <ui-title>${e(t("protectionTitle"))}</ui-title>
      <ui-note class="vpn-note">${e(t("blockedHelp"))}</ui-note>
      <ui-actions><ui-button as="a" href="vpn-blocked.html" target="_blank" rel="noopener">${e(t("protectionDetails"))}</ui-button>
      ${button(t("releaseNetwork"), "disconnect", "", "vpn-danger")}</ui-actions>
    </ui-card>`;
  }
  function render() {
    if (!hydrated || disposed) return;
    const oldScroll = root.scrollTop;
    const previousList = root.querySelector("[data-domain-list]");
    const domainListScroll = previousList?.scrollTop || 0;
    const focusedNavigation = (hostNavigation || root).contains(document.activeElement)
      ? document.activeElement.dataset.page
      : null;
    const focused = root.contains(document.activeElement)
      ? document.activeElement
      : null;
    const focusKey = focused?.getAttribute("data-field");
    const featureKey = focused?.dataset.feature || focused?.dataset.retryFeature;
    const selection =
      focused?.selectionStart != null
        ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection]
        : null;
    const focusGroup =
      focused?.tagName === "SUMMARY"
        ? focused.parentElement.dataset.countryGroup
        : null;
    const freeOpen = Boolean(root.querySelector("[data-free]")?.open);
    root.lang = model.locale;
    const recovery = model.snapshot.signedIn && model.needsLogin ? asyncStateMarkup({
      kind: "error", text: t("sessionRejected"), retry: t("signInAgain"), action: "login", disabled: model.busy,
    }) : "";
    const statusMessage = model.offline ? "offline" :
      model.snapshot.signedIn && model.incognitoAllowed === false ? "incognitoUnavailable" : "";
    root.innerHTML = renderUi(`<div class="vpn-app">
      ${hostNavigation ? "" : navigationMarkup()}
      ${statusMessage ? `<ui-notice class="vpn-banner ui-notice-warning">${e(t(statusMessage))}</ui-notice>` : ""}
      <ui-notice class="vpn-error ui-notice-error" role="alert" ${model.error ? "" : "hidden"}>${e(model.error)}</ui-notice>
      ${recovery}${panelMarkup()}${protectionMarkup()}
      <footer class="vpn-provider-note ui-footer-note">${e(t("provider"))}</footer>
    </div>`);
    activeRoute.sync(model.page === "connection" && model.snapshot.signedIn && !model.offline &&
      !model.networkBlocked && status() === "connected" ? model.state : undefined);
    let domainList = root.querySelector("[data-domain-list]");
    if (domainList) {
      if (previousList) {
        domainList.replaceWith(previousList);
        domainList = previousList;
      }
      renderDomainList(domainList, domainRules(model.draft, model.draft.mode).map(rule => ({
        domain: rule.domain, detail: rule.withSubDomains ? t("subdomains") : "",
      })), {
        removeLabel: domain => t("remove") + " " + domain,
        action: "remove-domain",
        context: model.draft.mode,
        previousFocus: focused,
        fallback: root.querySelector("[data-domain-input]"),
        disabled: model.busy || !model.snapshot.splitControllable || model.snapshot.featuresReady === false,
      });
      domainList.scrollTop = domainListScroll;
    }
    const editor = root.querySelector("[data-domain-editor]");
    disposeDomainEditor?.();
    if (editor) {
      editor.querySelector("[data-domain-empty]").hidden = Boolean(domainRules(model.draft, model.draft.mode).length);
      disposeDomainEditor = bindDomainEditor(editor, {
        normalize: normalizeDomain,
        onAdd: domain => addDomain(domain),
        onError() {model.error = t("invalidDomain"); render();},
      });
    }
    const importerHost = root.querySelector("[data-bookmark-importer]");
    if (importerHost) { bookmarkImporter.attach(importerHost); void bookmarkImporter.refresh().catch(() => {}); }
    if (hostNavigation) hostNavigation.innerHTML = renderUi(navigationMarkup());
    if (focusedNavigation) (hostNavigation || root).querySelector(`[data-page="${focusedNavigation}"]`)?.focus({ preventScroll: true });
    const freeDetails = root.querySelector("[data-free]");
    if (freeDetails) freeDetails.open = freeOpen;
    root.scrollTop = oldScroll;
    if (focusGroup) {
      [...root.querySelectorAll("[data-country-group]")]
        .find((node) => node.dataset.countryGroup === focusGroup)
        ?.querySelector("summary")
        .focus({ preventScroll: true });
    }
    if (featureKey) {
      [...root.querySelectorAll("[data-feature]")].find(input => input.dataset.feature === featureKey)
        ?.focus({ preventScroll: true });
    } else if (focusKey) {
      const element = [...root.querySelectorAll("[data-field]")].find(
        (input) => input.dataset.field === focusKey,
      );
      element?.focus({ preventScroll: true });
      if (selection && element?.selectionStart != null)
        element.setSelectionRange(...selection);
    }
  }
  function stopChecking() {
    clearInterval(connectionTimer);
    connectionTimer = undefined;
  }
  function startChecking() {
    if (connectionTimer) return;
    attemptTime = Date.now();
    const check = () =>
      engine.checkConnection(attemptTime).catch((error) => {
        model.connectionUncertain ||= uncertainError(error);
        model.error = presentError(error);
        render();
      });
    connectionTimer = setInterval(check, 3000);
    void check();
  }
  async function refresh(refreshServers = false) {
    if (loadingPromise) return loadingPromise;
    const revision = stateRevision;
    model.loading = !model.snapshot.signedIn;
    model.serversLoading = true;
    model.serversError = "";
    render();
    loadingPromise = (async () => {
      try {
        const snapshot = await engine.load((partial) => {
          if (
            disposed ||
            (stateRevision !== revision && model.state.state === "logged-out")
          )
            return;
          model.snapshot = { ...model.snapshot, ...partial };
          model.loading = false;
          if (stateRevision === revision && partial.state) {
            model.state = partial.state;
            model.connectionUncertain = uncertainError(partial.state.error);
            model.networkBlocked = partial.state.state === "blocked" || blockedError(partial.state.error);
            model.error = partial.state.error
              ? presentError(partial.state.error)
              : "";
          }
          if (!model.dirty) restoreRules();
          render();
        }, refreshServers);
        if (disposed) return;
        if (stateRevision !== revision && model.state.state === "logged-out") {
          model.snapshot = { signedIn: false };
          restoreRules();
          return;
        }
        model.snapshot = snapshot;
        if (!snapshot.signedIn) clearSessionEdits();
        if (stateRevision === revision) {
          model.needsLogin = false;
          model.state = snapshot.state || { state: "disconnected" };
          model.connectionUncertain = uncertainError(snapshot.state?.error);
          model.networkBlocked = snapshot.state?.state === "blocked" || blockedError(snapshot.state?.error);
          model.error = snapshot.state?.error
            ? presentError(snapshot.state.error)
            : "";
        }
        if (!model.dirty) restoreRules();
        if (model.state.state === "connecting") startChecking();
      } catch (error) {
        model.connectionUncertain ||= uncertainError(error);
        if (model.snapshot.signedIn) model.serversError = presentError(error);
        else model.error = presentError(error);
      } finally {
        model.serversLoading = false;
        model.loading = false;
        loadingPromise = undefined;
        render();
        if (initialScroll !== undefined) {
          root.scrollTop = initialScroll;
          initialScroll = undefined;
        }
      }
    })();
    return loadingPromise;
  }
  async function run(action) {
    if (model.busy) return;
    model.busy = true;
    model.error = "";
    render();
    try {
      await action();
    } catch (error) {
      model.connectionUncertain ||= uncertainError(error);
      model.networkBlocked ||= blockedError(error);
      model.error = presentError(error);
    } finally {
      model.busy = false;
      render();
    }
  }
  async function navigate(page) {
    if (!pages.includes(page)) return;
    await autoSave.flush();
    await flushFeatures();
    if (disposed || model.dirty) return;
    initialScroll = undefined;
    model.page = page;
    root.scrollTop = 0;
    render();
    await saveView();
  }
  function addDomain(domain = normalizeDomain(model.domain)) {
    try {
      const rules = model.draft.value;
      const existing = rules.find(
        (rule) =>
          rule.domain === domain &&
          (rule.mode || "exclude") === model.draft.mode,
      );
      if (existing) existing.withSubDomains = model.subdomains;
      else
        rules.push({
          domain,
          withSubDomains: model.subdomains,
          mode: model.draft.mode,
        });
      model.domain = "";
      model.error = "";
      return saveRules();
    } catch {
      model.error = t("invalidDomain");
      render();
    }
  }
  const click = async (event) => {
    const button = event.target.closest("[data-action]");
    if (
      !button ||
      (!root.contains(button) && !hostNavigation?.contains(button)) ||
      button.disabled
    )
      return;
    const action = button.dataset.action;
    if (action === "check-route") {
      activeRoute.refresh();
      return;
    }
    if (action === "navigate") {
      void navigate(button.dataset.page);
      return;
    }
    if (action === "servers") {
      void navigate("servers");
      return;
    }
    if (action === "more") {
      model.limits[button.dataset.list] =
        (model.limits[button.dataset.list] || 50) + 50;
      const previous = button.closest("[data-country-group]").querySelectorAll("[data-server]").length;
      render();
      const group = [...root.querySelectorAll("[data-country-group]")].find(item => item.dataset.countryGroup === button.dataset.list);
      const added = [...group.querySelectorAll("[data-server]")].slice(previous);
      (added.find(item => !item.disabled) || group.querySelector("summary")).focus();
      return;
    }
    if (action === "remove-domain") {
      model.draft.value = model.draft.value.filter(
        (rule) =>
          !(
            rule.domain === button.dataset.domain &&
            (rule.mode || "exclude") === model.draft.mode
          ),
      );
      void saveRules();
      return;
    }
    if (button.dataset.retryFeature) {
      const key = button.dataset.retryFeature;
      if (canEditFeature(key)) void model.featureEdits.get(key)?.save.retry();
      return;
    }
    if (action === "retry-rules") { if (model.splitError && !invalidSplit()) void autoSave.retry(); return; }
    if (action === "confirm-signout") {
      await autoSave.flush();
      await flushFeatures();
      if (model.dirty) return;
      const revision = stateRevision;
      if (model.busy || !await confirmAction(root.ownerDocument, t("confirmSignOut"), {
        locale: model.locale, title: t("signOut"), confirmLabel: t("signOut"), cancelLabel: t("keepAccount"),
        confirmAction: "signout", cancelAction: "cancel-signout",
      }) || disposed || revision !== stateRevision) return;
      void run(async () => {
        await engine.signOut();
        if (disposed) return;
        model.needsLogin = false;
        model.snapshot = {signedIn: false};
        clearSessionEdits();
        model.state = {state: "disconnected"};
        stopChecking();
      });
      return;
    }
    if (action === "refresh") {
      void refresh(true);
      return;
    }
    if (action === "disconnect" && model.networkBlocked) {
      const revision = stateRevision;
      if (!await confirmAction(root.ownerDocument, t("confirmRelease"), {
        locale: model.locale, title: t("confirmReleaseTitle"),
        confirmLabel: t("releaseNetwork"), cancelLabel: t("keepBlocked"),
      }) || revision !== stateRevision) return;
    }
    if (disposed) return;
    void run(async () => {
      if (action === "retry-fastest") {
        await engine.retryConnection("fastest");
      } else if (action === "retry-connection") {
        await engine.retryConnection();
      }
      if (action === "login") {
        await engine.signIn();
      }
      if (["fastest", "random", "connect", "recent"].includes(action)) {
        // Pending text is a local action state; connection status comes from worker broadcasts.
        const revision = stateRevision;
        if (action === "recent")
          await engine.connectRecent(
            model.snapshot.recents[Number(button.dataset.index)],
          );
        else
          await engine.connect(
            button.dataset.server,
            action === "random" ? "random" : "fastest",
          );
        if (
          revision === stateRevision &&
          !["connected", "connecting", "blocked"].includes(model.state.state)
        ) {
          model.state = { state: "connecting" };
          startChecking();
        }
      }
      if (action === "disconnect") {
        await engine.disconnect();
        model.networkBlocked = false;
        model.error = "";
      }
    });
  };
  const input = (event) => {
    const field = event.target.dataset.field;
    if (field === "search") {
      model.query = event.target.value;
      model.limits.servers = 50;
      render();
    }
    if (field === "domain") model.domain = event.target.value;
  };
  const change = (event) => {
    const field = event.target.dataset.field;
    if (field === "server-filter") {
      model.filter = event.target.value;
      model.limits.servers = 50;
      render();
    }
    if (field === "locale") {
      void run(() => preferences.locale.set(event.target.value));
    }
    if (field === "split-mode") {
      model.draft.mode = event.target.value;
      void saveRules();
    }
    if (field === "block-direct-on-failure") {
      model.draft.blockDirectOnFailure = event.target.checked;
      void saveRules();
    }
    if (field === "split-enabled") {
      model.draft.enabled = event.target.checked;
      void saveRules();
    }
    if (field === "subdomains") model.subdomains = event.target.checked;
    const feature = event.target.dataset.feature;
    if (feature && !event.target.disabled) editFeature(feature, event.target.checked);
  };
  const submit = event => {
    if (event.target.matches('[data-split]')) event.preventDefault();
  };
  const scroll = () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      void saveView();
    }, 150);
  };
  const unsubscribe = engine.subscribe((type, data) => {
    if (disposed) return;
    if (type === "loginComplete" && model.needsLogin) {
      // Refresh only the account and server list. Connection actions remain explicit.
      const reload = () => { if (!disposed && model.needsLogin) void refresh(true); };
      if (loadingPromise) void loadingPromise.then(reload);
      else reload();
      return;
    }
    if (type === "servers" && Array.isArray(data)) {
      model.snapshot.servers = data;
      render();
      return;
    }
    if (
      type === "changeState" &&
      ["connected", "connecting", "blocked", "disconnected", "logged-out"].includes(
        data?.state,
      )
    ) {
      stateRevision++;
      model.state = { state: data.state, server: data.server };
      model.connectionUncertain = uncertainError(data.error);
      model.networkBlocked = data.state === "blocked" || blockedError(data.error);
      model.error = data.error ? presentError(data.error) : "";
      if (data.state === "connecting") startChecking();
      else stopChecking();
      if (data.state === "logged-out") {
        model.snapshot = { signedIn: false };
        clearSessionEdits();
      } else if (!model.snapshot.signedIn && started) {
        void refresh();
      }
      render();
    }
  });
  const stopLocale = preferences.locale.watch((locale) => {
    model.locale = locale;
    render();
  });
  const stopTheme = preferences.bindTheme(root, (_theme, resolved) => {
    if (root.parentElement === document.body)
      document.documentElement.dataset.superTheme = resolved;
  });
  const toggleCountry = (event) => {
    const details = event.target;
    const key = details.dataset?.countryGroup;
    if (
      !key ||
      !root.contains(details) ||
      openCountries.has(key) === details.open
    )
      return;
    if (details.open) openCountries.add(key);
    else openCountries.delete(key);
    render();
  };
  root.addEventListener("toggle", toggleCountry, true);
  root.addEventListener("click", click);
  hostNavigation?.addEventListener("click", click);
  root.addEventListener("input", input);
  root.addEventListener("change", change);
  root.addEventListener("submit", submit);
  root.addEventListener("scroll", scroll, { passive: true });
  const show = () => {
    activeRoute.refresh();
    if (!started) {
      started = true;
      void refresh();
    }
  };
  const onNetworkChange = () => {
    model.offline = window.navigator.onLine === false;
    render();
  };
  window.addEventListener("offline", onNetworkChange);
  window.addEventListener("online", onNetworkChange);
  try {
    browser?.extension?.isAllowedIncognitoAccess?.(allowed => {
      if (browser.runtime?.lastError) return;
      model.incognitoAllowed = allowed;
      render();
    });
  } catch { /* Older Chromium variants may omit the permission query. */ }
  root.addEventListener("super-vpn:show", show);
  const initialRevision = stateRevision;
  const [saved, connection] = await Promise.all([
    engine.readView().catch(() => undefined),
    engine.readConnection?.().catch(() => undefined),
  ]);
  if (!disposed) {
    model.page = restorePage(saved?.page);
    initialScroll = Math.max(0, Number(saved?.scrollTop) || 0);
    if (connection && initialRevision === stateRevision) {
      model.snapshot = { ...model.snapshot, ...connection };
      model.state = connection.state;
      model.loading = false;
      model.networkBlocked = connection.state?.state === "blocked" || blockedError(connection.state?.error);
      model.connectionUncertain = uncertainError(connection.state?.error);
      if (connection.state?.error)
        model.error = presentError(connection.state.error);
    } else if (stateRevision !== initialRevision) {
      model.snapshot.signedIn = model.state.state !== "logged-out";
      model.loading = false;
    }
    hydrated = true;
    render();
    if (model.state.state === "connecting") startChecking();
  }
  if (!root.closest("[hidden]")) show();
  const onPageHide = event => { if (!event.persisted) dispose(); };
  const dispose = () => {
    if (disposed) return;
    window.removeEventListener("pagehide", onPageHide);
    disposed = true;
    activeRoute.dispose();
    bookmarkImporter.dispose(); disposeDomainEditor?.(); cancelConfirmation(root.ownerDocument);
    stopChecking();
    clearTimeout(scrollTimer);
    unsubscribe();
    stopLocale();
    stopTheme();
    window.removeEventListener("offline", onNetworkChange);
    window.removeEventListener("online", onNetworkChange);
    root.removeEventListener("toggle", toggleCountry, true);
    root.removeEventListener("click", click);
    hostNavigation?.removeEventListener("click", click);
    hostNavigation?.replaceChildren();
    root.removeEventListener("input", input);
    root.removeEventListener("change", change);
    root.removeEventListener("submit", submit);
    root.removeEventListener("scroll", scroll);
    root.removeEventListener("super-vpn:show", show);
  };
  window.addEventListener("pagehide", onPageHide);
  return { refresh, navigate, dispose };
}
