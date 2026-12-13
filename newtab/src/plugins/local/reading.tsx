/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { API } from "../types";
import { UiCheck, UiInput, UiStack } from "../../ui";
import { usePushError } from "../../contexts/error";
import { t } from "../../locales/ui";
import { useTime } from "../../hooks/useTime";
import "./reading.css";

type Excerpt = { quote_first?: string; quote_time_case?: string; quote_last?: string; title?: string; author?: string };
type Passage = API<{ showBookAndAuthor: boolean; centerText: boolean }, Excerpt>;
type Saying = API<{ category?: string }, { quote: string; author?: string; timestamp: number; category?: string }>;
const subjects = {
  inspire: "Inspiring", management: "Management", sports: "Sports", life: "Life", funny: "Funny",
  love: "Love", art: "Art", students: "Students", bible: "Bible Verses", developerexcuses: "Notes from the coding desk",
};

async function read(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}

async function daily(topic: string, signal: AbortSignal) {
  const bible = topic === "bible";
  const endpoint = bible
    ? "https://quotes.rest/bible/vod.json" : "https://quotes.rest/qod.json?category=" + encodeURIComponent(topic);
  const { contents } = await read(endpoint, signal);
  const record = contents?.quotes?.[0];
  const author = bible ? contents?.book + " " + contents?.chapter + ":" + contents?.number : record?.author;
  const raw = bible ? contents?.verse : record?.quote;
  if (typeof raw !== "string" || !raw.trim()) throw Error("Empty");
  const line = raw.trim().replace(/\s+/g, " ").replace(/\.{3,}/g, "…").replace(/ - /g, "—")
    .replace(/(^|\s)['"]/g, "$1‘").replace(/['"]/g, "’");
  const quote = /[.!?…’]$/.test(line) ? line : line + ".";
  return { category: topic, quote, author: typeof author === "string" ? author : undefined, timestamp: Date.now() };
}

async function passage(minute: string, signal: AbortSignal): Promise<Excerpt> {
  const options = await read("https://raw.githubusercontent.com/lbngoc/literature-clock/master/docs/times/" + minute + ".json", signal);
  if (!Array.isArray(options)) throw Error("Missing");
  const entry = options[Math.floor(Math.random() * options.length)];
  if (!entry || typeof entry.quote_time_case !== "string") throw Error("Unavailable");
  for (const key of ["title", "author", "quote_first", "quote_last"])
    if (entry[key] != null && typeof entry[key] !== "string") throw Error("Malformed");
  return entry;
}

// Leave the current item visible while offline. Cancel requests on replacement,
// including a change of minute, an expired cache or a closed widget.
function useReading<T>(api: Pick<API<unknown, T>, "loader" | "setCache">,
  key: string | null, query: (key: string, signal: AbortSignal) => Promise<T>) {
  const report = usePushError();
  React.useEffect(() => {
    if (!key) return;
    const job = new AbortController();
    const timeout = window.setTimeout(() => job.abort(), 30000);
    let live = true;
    api.loader.push();
    query(key, job.signal).then(result => {
      if (live && !job.signal.aborted) api.setCache(result);
    }).catch(() => {
      if (live) report({ message: t("Could not refresh the quotation.") });
    }).finally(() => {
      window.clearTimeout(timeout);
      api.loader.pop();
    });
    return () => { live = false; window.clearTimeout(timeout); job.abort(); };
  }, [key, query]);
}

function deskNotes() {
  return [
    t("My rubber duck requested a second opinion."),
    t("I fixed the typo in the wrong branch."),
    t("The loading bar is waiting for a progress report."),
    t("The calendar test picked the one month without a 30th."),
    t("I named the folder temporary three years ago."),
    t("My coffee finished compiling first."),
    t("The shortcut took the scenic route."),
    t("The dark theme hid my last semicolon."),
    t("I found the missing pixel on the other monitor."),
    t("The meeting about shorter builds ran long."),
    t("The undo button asked for a day off."),
    t("I left a reminder to document the reminder."),
  ];
}

export function Quotation(api: Saying) {
  const { data, cache } = api;
  const category = data?.category || "inspire";
  const original = React.useRef(category);
  const now = useTime("absolute").valueOf();
  const local = category === "developerexcuses";
  const cachedCategory = cache?.category ?? original.current;
  const fresh = cache && now - cache.timestamp < 3600000 && cachedCategory === category;
  useReading(api, local || fresh ? null : category, daily);
  if (local) {
    const notes = deskNotes();
    return <div className="Quote"><h4 className="QuoteContent">“{notes[Math.floor(now / 3600000) % notes.length]}”</h4></div>;
  }
  if (!cache || cachedCategory === "developerexcuses") return null;
  return <div className="Quote">
    <h4 className="QuoteContent">“{cache.quote}”{cache.author && <sub><br />— {cache.author}</sub>}</h4>
  </div>;
}

export function QuotationPanel({ data, setData }: Saying) {
  const group = React.useId();
  return <UiStack>
    {["Quote of the day", "Hourly humor"].map((title, i) =>
      <section key={title}><h5>{t(title)}</h5>
        {Object.entries(subjects).filter(([id]) => (id === "developerexcuses") === Boolean(i))
          .map(([id, name]) => <UiCheck key={id}>
            <UiInput type="radio" name={group} checked={id === (data?.category ?? "inspire")}
              onChange={() => setData({ ...data, category: id })} />{t(name)}
          </UiCheck>)}
        {i ? <p>{t("A new line every hour, even offline.")}</p> :
          <p>{t("Powered by")} <a target="_blank" rel="noopener noreferrer"
            href="https://theysaidso.com/">They Said So</a></p>}
      </section>)}
  </UiStack>;
}

export function BookTime(api: Passage) {
  const time = useTime();
  const minute = [time.getHours(), time.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
  useReading(api, minute, passage);
  const item = api.cache;
  if (!item) return null;
  return <div className={api.data?.centerText ? "LiteratureClock center" : "LiteratureClock"}>
    <blockquote><span>{item.quote_first}</span><strong>{item.quote_time_case}</strong><span>{item.quote_last}</span></blockquote>
    {api.data?.showBookAndAuthor !== false && item.title && item.author && <cite>— {item.title}, {item.author}</cite>}
  </div>;
}

export function BookPanel({ data = { centerText: false, showBookAndAuthor: true }, setData }: Passage) {
  return <UiStack>{(["showBookAndAuthor", "centerText"] as const).map(key =>
    <UiCheck key={key}><UiInput type="checkbox" checked={data[key]}
      onChange={e => setData({ ...data, [key]: e.currentTarget.checked })} />
      {t(key === "centerText" ? "Center the passage" : "Include the title and author")}
    </UiCheck>)}</UiStack>;
}
