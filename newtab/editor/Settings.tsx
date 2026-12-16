/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useEditor } from "./runtime";
import BackgroundOptions from "./Background";
import WidgetList from "./Widgets";
import Preferences from "./System";
import "./Settings.sass";

function download(json: string) {
  const file = new Blob([json], { type: "application/json" });
  const address = URL.createObjectURL(file);
  try {
    const anchor = document.createElement("a");
    anchor.download = "tabliss.json";
    anchor.href = address;
    anchor.click();
  } finally { URL.revokeObjectURL(address); }
}

function DataActions() {
  const { t, actions, ui, confirm } = useEditor();
  const [loading, busy] = React.useState(false);
  const [error, report] = React.useState("");
  const active = React.useRef<{ picker?: HTMLInputElement }>();
  function cancel() {
    active.current?.picker?.remove();
    active.current = undefined;
  }
  React.useEffect(() => cancel, []);

  async function reset() {
    cancel();
    const task = {};
    active.current = task;
    const accepted = await confirm(t("Delete all new tab settings? This action cannot be undone."));
    if (accepted && active.current === task) actions.resetStore();
  }

  function choose() {
    if (loading) return;
    cancel();
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "application/json,.json";
    picker.hidden = true;
    active.current = { picker };
    picker.addEventListener("cancel", () => picker.remove(), { once: true });
    picker.onchange = async () => {
      const selected = picker.files?.item?.(0) ?? picker.files?.[0];
      picker.remove();
      if (!selected || active.current?.picker !== picker) return;
      busy(true);
      report("");
      try {
        const parsed = JSON.parse(await selected.text());
        if (active.current?.picker === picker) actions.importStore(parsed);
      } catch (reason) {
        if (active.current?.picker === picker) {
          const detail = reason instanceof Error ? t(reason.message) : String(reason);
          report(t("Invalid import file: ") + detail);
        }
      } finally {
        if (active.current?.picker === picker) busy(false);
      }
    };
    // The document outside the modal editor is inert during file selection.
    (document.querySelector("dialog.Settings[open]") ?? document.body).append(picker);
    picker.click();
  }

  return <>
    <ui.UiActions className="settings-data-actions">
      <ui.UiButton disabled={loading} onClick={choose}>{t("Import")}</ui.UiButton>
      <ui.UiButton onClick={() => download(actions.exportStore())}>{t("Export")}</ui.UiButton>
      <ui.UiButton disabled={loading} className="ui-button-danger" onClick={reset}>{t("Reset")}</ui.UiButton>
    </ui.UiActions>
    <ui.UiAsyncState kind={error ? "error" : loading ? "loading" : ""} text={error || t("Loading...")}
      retry={error ? t("Try again") : undefined} onRetry={choose} />
  </>;
}

export default function Settings() {
  const { t, Logo, Icon, ui, toggleSettings, dialog } = useEditor();
  return <ui.UiDialog {...dialog} className="Settings" aria-label={t("Settings")} onDismiss={toggleSettings}
    onKeyDownCapture={event => {
      if (event.key === "Escape" && (event.nativeEvent.isComposing || event.defaultPrevented ||
          event.ctrlKey || event.metaKey || event.altKey)) event.stopPropagation();
    }}>
    <div className="plane">
      <header className="editor-heading">
        <Logo />
        <ui.UiButton className="ui-button-secondary ui-button-icon" aria-label={t("Close")}
          title={t("Close")} onClick={toggleSettings}><Icon name="x" /></ui.UiButton>
      </header>
      <BackgroundOptions />
      <WidgetList />
      <Preferences />
      <DataActions />
    </div>
  </ui.UiDialog>;
}
