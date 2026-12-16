import React, { useEffect, useId, useRef } from "react";
import type { AutoSave, AutoSaveState } from "../../../../../ui/autosave";
import { t } from "../../../locales/ui";
import { UiAsyncState, UiButton, UiCard, UiCheck, UiField, UiInput, UiTitle } from "../../../ui";
import { Icon } from "../../../views/shared";
import { defaultMapAppearance, defaultPointerSensitivity, MapAppearance } from "./browserBookmarks";
import { SpotifyMapSettings } from "./SpotifyPlayer";

type SettingControl<T> = { state: AutoSaveState<T>; writer: AutoSave<T> };

function MapAppearanceSettings({ appearance, update, blur, opacity, widgets, loadError, retryLoad }: {
  appearance?: MapAppearance;
  update<K extends keyof MapAppearance>(setting: K, value: MapAppearance[K]): void;
  blur: SettingControl<number>;
  opacity: SettingControl<number>;
  widgets: SettingControl<boolean>;
  loadError: boolean;
  retryLoad(): void;
}) {
  const current = appearance ?? defaultMapAppearance;
  const controls = [blur, opacity, widgets];
  const failed = controls.find(control => control.state.error);
  return <section className="bm-map-appearance" aria-label={t("Map appearance")}>
    {([
      ["blur", "Background blur", 24, "px"],
      ["opacity", "Background opacity", 100, "%"],
    ] as const).map(([setting, label, max, unit]) => <UiField className="bm-sensitivity-field" key={setting}>
      <span>{t(label)}</span><span aria-hidden="true">{current[setting]}{unit}</span>
      <UiInput type="range" min={0} max={max} step={1} value={current[setting]} disabled={!appearance}
        aria-valuetext={`${current[setting]}${unit}`}
        onChange={event => update(setting, event.currentTarget.valueAsNumber)} />
    </UiField>)}
    <UiCheck>
      <UiInput type="checkbox" checked={current.hideWidgets} disabled={!appearance}
        onChange={event => update("hideWidgets", event.currentTarget.checked)} />
      {t("Hide new tab widgets while the map is open")}
    </UiCheck>
    <UiAsyncState kind={loadError || failed ? "error" : !appearance ? "loading" : ""}
      text={t(loadError ? "Could not load the bookmark map setting." : failed
        ? "The bookmark map setting could not be saved." : "Loading...")}
      retry={loadError || failed ? t("Try again") : undefined}
      onRetry={() => loadError ? retryLoad() : void failed?.writer.retry()} />
  </section>;
}

export function BookmarkMapHeader({ active, libraryButton, dialog, mapSettingsOpen, mapSettingsButton, onOpenChange, close,
  sensitivity, appearanceSettings, spotify }: {
  active: boolean;
  libraryButton?: React.ReactNode;
  dialog: React.RefObject<HTMLDialogElement>;
  mapSettingsOpen: boolean;
  mapSettingsButton: React.RefObject<HTMLButtonElement>;
  onOpenChange(open: boolean): void;
  close(): void;
  sensitivity: {
    value?: number;
    loadError: boolean;
    retryLoad(): void;
    set(value: number): void;
    control: SettingControl<number>;
  };
  appearanceSettings: React.ComponentProps<typeof MapAppearanceSettings>;
  spotify: React.ComponentProps<typeof SpotifyMapSettings>;
}) {
  const mapSettings = useRef<HTMLDivElement>(null);
  const mapSettingsId = useId();
  const pointerSensitivity = sensitivity.value;
  useEffect(() => {
    const element = dialog.current;
    if (!active || !mapSettingsOpen || !element) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!mapSettings.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      mapSettingsButton.current?.focus({ preventScroll: true });
    };
    element.addEventListener("pointerdown", dismissOutside, true);
    element.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      element.removeEventListener("pointerdown", dismissOutside, true);
      element.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [active, dialog, mapSettingsOpen, mapSettingsButton, onOpenChange]);
  return (
    <header className="bm-header">
      <UiTitle><Icon name="star" size={17} />{t("Bookmark map")}</UiTitle>
      <div className="bm-header-actions">
        {libraryButton}
        <div className="bm-map-settings" ref={mapSettings}>
          <UiButton className="bm-icon-button ui-button-secondary" ref={mapSettingsButton}
            aria-label={t("Bookmark map settings")} title={t("Bookmark map settings")}
            aria-controls={mapSettingsId} aria-expanded={mapSettingsOpen} onClick={() => onOpenChange(!mapSettingsOpen)}>
            <Icon name="settings" size={17} />
          </UiButton>
          <UiCard as="section" className="bm-settings-panel" id={mapSettingsId} hidden={!mapSettingsOpen}
            aria-label={t("Bookmark map settings")}>
            <UiField className="bm-sensitivity-field">
              <span>{t("Mouse sensitivity")}</span>
              <span aria-hidden="true">{pointerSensitivity ?? defaultPointerSensitivity}%</span>
              <UiInput type="range" min={0} max={200} step={1} value={pointerSensitivity ?? defaultPointerSensitivity}
                aria-valuetext={`${pointerSensitivity ?? defaultPointerSensitivity}%`} disabled={pointerSensitivity === undefined}
                onChange={event => sensitivity.set(event.currentTarget.valueAsNumber)} />
            </UiField>
            {sensitivity.loadError ? (
              <UiAsyncState kind="error" text={t("Could not load the bookmark map setting.")} retry={t("Try again")}
                onRetry={sensitivity.retryLoad} />
            ) : (
              <UiAsyncState kind={sensitivity.control.state.error ? "error" : pointerSensitivity === undefined ? "loading" : ""}
                text={t(sensitivity.control.state.error ? "The bookmark map setting could not be saved." : "Loading...")}
                retry={sensitivity.control.state.error ? t("Try again") : undefined} onRetry={() => void sensitivity.control.writer.retry()} />
            )}
            {mapSettingsOpen && <>
              <MapAppearanceSettings {...appearanceSettings} />
              <SpotifyMapSettings {...spotify} />
            </>}
          </UiCard>
        </div>
        <UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close")} onClick={close}><Icon name="x" size={17} /></UiButton>
      </div>
    </header>
  );
}
