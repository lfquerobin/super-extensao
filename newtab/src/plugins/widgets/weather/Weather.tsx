import { UiSurfaceButton } from "../../../ui";
import React, { useRef } from "react";
import { Icon } from "../../../views/shared";
import { t } from "../../../locales/ui";
import { useTime } from "../../../hooks";
import { useRemoteCache } from "../useRemoteCache";
import { current, forecast, placeKey, symbol } from "./api";
import { defaults, Props } from "./types";
import "./Weather.sass";

export default function Weather({ data, cache, loader, setData, setCache }: Props) {
  const settings = { ...defaults, ...data };
  const place = placeKey(settings);
  const legacyPlace = useRef(place);
  const valid = place && (cache?.place ?? legacyPlace.current) === place && Array.isArray(cache?.conditions);
  const failed = useRemoteCache(
    place,
    valid ? cache!.timestamp : 0,
    21600000,
    loader,
    (signal) => forecast(settings, signal),
    setCache
  );
  const now = useTime("absolute").getTime();
  const reading = valid ? current(cache!.conditions, now) : null;
  return (
    <div className="Weather">
      {!reading ? (
        failed ? (
          t("Data unavailable")
        ) : (
          "–"
        )
      ) : (
        <>
          <UiSurfaceButton
            title={t("Show or hide humidity and apparent temperature")}
            aria-expanded={settings.showDetails}
            className="summary"
            onClick={() => setData({ ...settings, showDetails: !settings.showDetails })}
          >
            {settings.name}
            <Icon name={symbol(reading.weatherCode)} />
            <span className="temperature">{Math.round(reading.temperature)}°</span>
          </UiSurfaceButton>
          {settings.showDetails && (
            <div className="details">
              {t("Feels like")} <strong>{Math.round(reading.apparentTemperature)}°</strong>
              <br />
              {t("Humidity")} <strong>{reading.humidity}%</strong>
            </div>
          )}
        </>
      )}
    </div>
  );
}
