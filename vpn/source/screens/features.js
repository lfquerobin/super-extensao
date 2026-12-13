/* SPDX-License-Identifier: GPL-3.0-only */
import {domainRules, escapeHtml as e} from "../model";
import {domainEditorMarkup} from "../../../ui/domain-editor.js";
import {bookmarkImporterMarkup} from "../../../ui/bookmark-importer.js";
import {asyncStateMarkup, savePresentation} from "../../../ui/async-state.js";
export function createFeaturesView({model, t, invalidSplit}) {
  function feedback(state, action, idle = "", feature = "") {
    const {text, role, retry} = savePresentation(state, {
      saving: t("saving"), saved: t(feature ? "preferenceSaved" : "saved"), idle,
    });
    if (!text) return "";
    const attributes = feature ? `data-retry-feature="${feature}" aria-label="${e(t("retry") + " · " + t(feature))}"` : "";
    return `<ui-actions class="vpn-save-row">
      <span role="${role}" class="ui-inline-status" data-pending="${Boolean(state.dirty)}">${feature ? `<ui-sr>${e(t(feature))} </ui-sr>` : ""}${e(text)}</span>
      ${retry ? `<ui-button data-action="${action}" ${attributes}>${e(t("retry"))}</ui-button>` : ""}
    </ui-actions>`;
  }
  function bookmarkMarkup() {
    return bookmarkImporterMarkup({locale: model.locale}) + `<p class="vpn-note">${e(t("bookmarkHelp"))} ${e(t(model.draft.mode === "exclude" ? "bookmarkExclude" : "bookmarkInclude"))}</p>`;
  }
  function featuresMarkup() {
    const features = model.snapshot.features || {};
    const pending = model.snapshot.featuresReady === false || !model.snapshot.features;
    const resourceStatus = asyncStateMarkup({
      kind: pending ? model.serversError ? "error" : "loading" : "",
      text: t(model.serversError ? "featuresLoadFailed" : "featuresLoading"), detail: pending ? model.serversError : "",
      retry: pending && model.serversError ? t("retry") : "", action: "refresh", disabled: model.busy,
    });
    const toggles = [
      "autoConnect",
      "reconnectFastest",
      "preventWebrtcLeak",
      "notification",
      "secureCore",
      "recents",
    ]
      .filter((key) => features[key]?.available)
      .map((key) => {
        const config = features[key];
        const mandatory = key === "preventWebrtcLeak";
        const edit = !mandatory && config.controllable && model.featureEdits.get(key);
        const state = edit?.state;
        const dirty = Boolean(state?.saving || state?.error);
        const enabled = mandatory || (dirty ? edit.draft : config.enabled);
        const status = !pending && state ? feedback({
          saving: state.saving, dirty, saved: state.value === config.enabled,
          error: state.error ? t("preferenceFailed") : "",
        }, key === "reconnectFastest" ? "retry-reconnect" : "retry-feature", "", key) : "";
        const help = pending ? t("featuresLoading") : mandatory || config.controllable ? t(key + "Help")
          : key === "secureCore" && model.snapshot.account?.tier === 0 ? t("paid") : t("managed");
        return `<ui-toggle class="vpn-toggle">
          <span><strong>${e(t(key))}</strong><small>${e(help)}</small></span>
          <ui-switch data-feature="${key}" ${enabled ? "checked" : ""} ${pending || model.busy || mandatory || !config.controllable ? "disabled" : ""} />
        </ui-toggle>${status}`;
      })
      .join("");
    const rulesFeedback = feedback({
      saving: model.splitSaving, saved: model.saved, dirty: model.dirty,
      invalid: invalidSplit() ? t("includeEmpty") : "",
      error: model.splitError ? t("saveFailed") : "",
    }, "retry-rules", t("autoSaved"));
    const config = model.draft;
    const rules = domainRules(config, config.mode);
    const disabled = pending || model.busy || !model.snapshot.splitControllable;
    const editor = domainEditorMarkup({
      value: model.domain, subdomains: model.subdomains, count: rules.length,
      labels: {domain: t("domain"), add: t("add"), subdomains: t("subdomains"),
        empty: t("noDomains"), count: `${rules.length} ${t("domainsLabel")}`},
    });
    return `${resourceStatus}
      <ui-card as="section" class="vpn-card vpn-toggles">
        <h2>${e(t("features"))}</h2>${toggles}
      </ui-card>
      <ui-card as="section" class="vpn-card">
        <h2>${e(t("split"))}</h2><p class="vpn-note">${e(t("splitHelp"))}</p>
        <ui-form data-split><fieldset ${disabled ? "disabled" : ""}>
          <ui-toggle class="vpn-toggle">
            <span>${e(t("enableSplit"))}</span>
            <ui-switch data-field="split-enabled" ${config.enabled ? "checked" : ""} />
          </ui-toggle>
          <ui-toggle class="vpn-toggle">
            <span><strong>${e(t("blockDirectOnFailure"))}</strong><small>${e(t("blockDirectOnFailureHelp"))}</small></span>
            <ui-switch data-field="block-direct-on-failure" ${config.blockDirectOnFailure !== false ? "checked" : ""} />
          </ui-toggle>
          <ui-field class="vpn-field">
            <ui-control as="select" data-field="split-mode" aria-label="${e(t("split"))}">
              <option value="exclude" ${config.mode === "exclude" ? "selected" : ""}>${e(t("exclude"))}</option>
              <option value="include" ${config.mode === "include" ? "selected" : ""}>${e(t("include"))}</option>
            </ui-control>
          </ui-field>
          ${editor}${bookmarkMarkup()}${rulesFeedback}
        </fieldset></ui-form>
        ${!pending && !model.snapshot.splitControllable ? `<p class="vpn-note">${e(t("managed"))}</p>` : ""}
      </ui-card>`;
  }
  return featuresMarkup;
}
