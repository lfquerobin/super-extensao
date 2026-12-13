import React, { useEffect, useState, useRef } from "react";
import { t } from "../../../locales/ui";
import { UiButton, UiCheck, UiInput, UiField, UiActions, UiForm } from "../../../ui";
import { findPlace, placeKey } from "./api";
import { Props, defaults } from "./types";
export default function WeatherSettings({ data, setData }: Props) {
  const settings = { ...defaults, ...data };
  const [manual, mode] = useState(!!placeKey(settings));
  const [query, edit] = useState("");
  const [error, fail] = useState(false);
  const active = useRef<AbortController>();
  const latest = useRef(settings);
  latest.current = settings;
  function cancel() {
    active.current?.abort();
  }
  useEffect(() => cancel, []);
  async function locate(city: string) {
    fail(false);
    cancel();
    const token = new AbortController();
    active.current = token;
    try {
      const position = await findPlace(city, token.signal);
      if (!token.signal.aborted) {
        setData({ ...latest.current, ...position, name: city || undefined });
        mode(true);
      }
    } catch {
      if (!token.signal.aborted) fail(true);
    }
  }
  return (
    <div className="WeatherSettings">
      {manual ? (
        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {(["latitude", "longitude"] as const).map((field) => {
            const limit = field === "latitude" ? 90 : 180;
            return (
              <UiField key={field}>
                {t(field === "latitude" ? "Latitude" : "Longitude")}
                <UiInput
                  type="number"
                  min={-limit}
                  max={limit}
                  step="any"
                  defaultValue={settings[field]}
                  onChange={(e) => {
                    cancel();
                    const value = e.currentTarget.valueAsNumber;
                    if (Number.isFinite(value) && Math.abs(value) <= limit)
                      setData({ ...settings, [field]: value });
                  }}
                />
              </UiField>
            );
          })}
        </div>
      ) : (
        <UiForm
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) void locate(query.trim());
          }}
        >
          <UiField>
            {t("Place name")}
            <UiInput
              value={query}
              onChange={(e) => {
                cancel();
                edit(e.currentTarget.value);
              }}
            />
          </UiField>
          <UiButton type="submit" disabled={!query.trim()}>
            {t("Find by name")}
          </UiButton>
        </UiForm>
      )}
      <UiActions>
        <UiButton
          onClick={() => {
            cancel();
            fail(false);
            mode(!manual);
          }}
        >
          {t(manual ? "Find by name" : "Use latitude and longitude")}
        </UiButton>
        {navigator.geolocation && (
          <UiButton
            onClick={() => {
              mode(false);
              void locate("");
            }}
          >
            {t("Use current location")}
          </UiButton>
        )}
      </UiActions>
      {error && <p role="alert">{t("No location found. Check the spelling or try another city.")}</p>}
      {placeKey(settings) && (
        <>
          <UiField>
            {t("Name")}
            <UiInput
              value={settings.name ?? ""}
              onChange={(e) => setData({ ...settings, name: e.currentTarget.value })}
            />
          </UiField>
          <UiCheck>
            <UiInput
              type="checkbox"
              checked={settings.showDetails}
              onChange={(e) => setData({ ...settings, showDetails: e.currentTarget.checked })}
            />
            {t("Include humidity and apparent temperature")}
          </UiCheck>
          {(["si", "us"] as const).map((units) => (
            <UiCheck key={units}>
              <UiInput
                type="radio"
                checked={units === "us" ? settings.units === "us" : settings.units !== "us"}
                onChange={() => setData({ ...settings, units })}
              />
              {t(units === "si" ? "Metric units" : "Imperial units")}
            </UiCheck>
          ))}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            {t("Forecast from Open-Meteo.com")}
          </a>
        </>
      )}
    </div>
  );
}
