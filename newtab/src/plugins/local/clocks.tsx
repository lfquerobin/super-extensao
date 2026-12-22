/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useIntl } from "react-intl";
import { utcToZonedTime } from "date-fns-tz";
import { zonedTime } from "../../../engine/time";
import { useDisplayTime } from "../../hooks/useTime";
import { t } from "../../locales/ui";
import { UiCheck, UiField, UiInput, UiStack } from "../../ui";
import TimeZoneInput from "../../views/shared/timeZone/TimeZoneInput";
import { API } from "../types";
import { defaultData as clockDefaults, Props as ClockProps } from "../widgets/time/types";

type Name = API<{ name: string }>;
type Shift = API<{ days: number[]; startTime: string; endTime: string }>;
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const office = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };

export function Welcome({ data }: Name) {
  const hour = useDisplayTime().getHours();
  const phrases = ["Sleep well", "Rise and shine", "Good morning", "Hello", "Good afternoon", "Good evening", "Good night"];
  const phrase = phrases[[3, 6, 10, 14, 18, 22, 24].findIndex(limit => hour < limit)];
  return <div className="Greeting"><h2>{t(phrase)}{data?.name && ", " + data.name}</h2></div>;
}

export function NamePanel({ data, setData }: Pick<Name, "data" | "setData">) {
  return <UiField>{t("Name")}
    <UiInput type="text" value={data?.name ?? ""} placeholder={t("Optional name")}
      onChange={e => setData({ ...data, name: e.currentTarget.value })} />
  </UiField>;
}

function minutes(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function ShiftProgress({ data = office }: Shift) {
  const clock = useDisplayTime();
  const now = clock.getHours() * 60 + clock.getMinutes() + clock.getSeconds() / 60;
  const start = minutes(data.startTime);
  const end = minutes(data.endTime);
  const overnight = start > end;
  const carry = overnight && now <= end;
  const duration = end - start + (overnight ? 1440 : 0);
  const elapsed = now - start + (carry ? 1440 : 0);
  const day = (clock.getDay() + (carry ? 6 : 0)) % 7;
  const percent = duration ? Math.floor(100 * elapsed / duration) : now < start ? 0 : 100;
  return <div className="WorkHours">
    {data.days.includes(day) && <h2>{Math.max(0, Math.min(100, percent))}%</h2>}
  </div>;
}

export function ShiftPanel({ data = office, setData }: Shift) {
  return <UiStack>
    {(["startTime", "endTime"] as const).map(field =>
      <UiField key={field}>{t(field === "startTime" ? "Start time" : "End time")}
        <UiInput type="time" required value={data[field]} onChange={({ currentTarget }) => {
          if (currentTarget.validity.valid) setData({ ...data, [field]: currentTarget.value });
        }} />
      </UiField>)}
    {weekdays.map((label, day) => <UiCheck key={label}>
      <UiInput type="checkbox" checked={data.days.includes(day)} onChange={({ currentTarget }) => {
        const days = new Set(data.days);
        if (currentTarget.checked) days.add(day);
        else days.delete(day);
        setData({ ...data, days: Array.from(days) });
      }} />{t(label)}
    </UiCheck>)}
  </UiStack>;
}

export function Clock({ data }: ClockProps) {
  const { locale } = useIntl();
  const opts = { ...clockDefaults, ...data };
  const { timeZone, hour12, showMinutes, showSeconds, showDayPeriod } = opts;
  const now = useDisplayTime(timeZone ? "absolute" : "zoned");
  const date = timeZone ? zonedTime(now, timeZone, utcToZonedTime) : now;
  const formatter = React.useMemo(() => new Intl.DateTimeFormat(locale, {
    hourCycle: hour12 ? "h12" : "h23", hour: "numeric",
    minute: showMinutes ? "2-digit" : undefined,
    second: showSeconds ? "2-digit" : undefined,
  }), [locale, hour12, showMinutes, showSeconds]);
  const text = formatter.formatToParts(date)
    .map(part => part.type === "dayPeriod" && showDayPeriod === false ? "" : part.value).join("").trim();
  const hands = [
    { key: "hours", angle: (date.getHours() + date.getMinutes() / 60) * 30, length: 20, width: 3, visible: true },
    { key: "minutes", angle: date.getMinutes() * 6, length: 35, width: 2, visible: showMinutes },
    { key: "seconds", angle: date.getSeconds() * 6, length: 40, width: 1.5, visible: showSeconds },
  ];
  return <div className="Time">
    {opts.mode === "analogue" ? <div className="Time Analogue">
      <svg role="img" aria-label={text} viewBox="-50 -50 100 100" stroke="currentColor" strokeLinecap="round">
        <circle r="45" strokeWidth="2" fill="none" />
        {hands.filter(hand => hand.visible).map(hand =>
          <line key={hand.key} className={hand.key} y2={-hand.length} strokeWidth={hand.width}
            transform={"rotate(" + hand.angle + ")"} />)}
        <circle r="3" fill="currentColor" />
      </svg>
    </div> : <div className="Time Digital"><h1>{text}</h1></div>}
    {opts.name && <h2>{opts.name}</h2>}
    {opts.showDate && <><hr /><h3>{date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}</h3></>}
  </div>;
}

export function ClockPanel({ data, setData }: ClockProps) {
  const value = { ...clockDefaults, ...data };
  const group = React.useId();
  const mode = value.mode === "analogue" ? 0 : value.hour12 ? 1 : 2;
  const flags = { showSeconds: "Display seconds", showMinutes: "Display minutes",
    showDayPeriod: "Show AM or PM", showDate: "Display date" };
  return <UiStack>
    <NamePanel data={{ name: value.name ?? "" }} setData={patch => setData({ ...value, ...patch })} />
    <UiField>{t("Time Zone")}<TimeZoneInput timeZone={value.timeZone}
      onChange={timeZone => setData({ ...value, timeZone })} /></UiField>
    {["Analogue", "12-hour digital", "24-hour digital"].map((label, i) =>
      <UiCheck key={label}><UiInput type="radio" name={group} checked={mode === i}
        onChange={() => setData({ ...value, mode: i ? "digital" : "analogue", hour12: i ? i === 1 : value.hour12 })} />
        {t(label)}
      </UiCheck>)}
    {(Object.keys(flags) as (keyof typeof flags)[]).map(flag =>
      flag === "showDayPeriod" && mode !== 1 ? null : <UiCheck key={flag}>
        <UiInput type="checkbox" checked={value[flag] ?? true}
          onChange={e => setData({ ...value, [flag]: e.currentTarget.checked })} />{t(flags[flag])}
      </UiCheck>)}
  </UiStack>;
}
