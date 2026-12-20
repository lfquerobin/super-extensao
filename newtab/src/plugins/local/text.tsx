/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { createPortal } from "react-dom";
import { UiField, UiNote, UiTextarea } from "../../ui";
import { t } from "../../locales/ui";
import { API } from "../types";

type Text = API<{ messages: string[] }>;
type Styles = API<{ input: string }>;
type Notebook = API<{ notes: { contents: string }[] }>;

const message = (data: Text["data"]) => data?.messages?.[0] ?? t("Add a message to your dashboard");

export function Caption({ data }: Text) {
  return <div className="Message"><h3 style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: "90vw" }}>{message(data)}</h3></div>;
}

export function CaptionPanel({ data, setData }: Text) {
  return <UiField>{t("Message")}
    <UiTextarea rows={3} value={message(data)} onChange={e => {
      const messages = [...(data?.messages ?? [])];
      messages[0] = e.currentTarget.value;
      setData({ ...data, messages });
    }} />
  </UiField>;
}

export function CustomStyle({ data }: Styles) {
  return createPortal(<style id="CustomCss">{data?.input ?? ""}</style>, document.head);
}

export function StylePanel({ data, setData }: Styles) {
  return <>
    <UiField>{t("Dashboard styles (CSS)")}
      <UiTextarea rows={3} spellCheck={false} style={{ fontFamily: "monospace" }}
        value={data?.input ?? ""} onChange={e => setData({ ...data, input: e.currentTarget.value })} />
    </UiField>
    <UiNote>{t("Custom CSS can change the entire dashboard. Check your styles after updates.")}</UiNote>
  </>;
}

export function Scratchpad({ data, setData }: Notebook) {
  const node = React.useRef<HTMLSpanElement>(null);
  const contents = data?.notes?.[0]?.contents ?? "";
  React.useLayoutEffect(() => {
    const field = node.current;
    if (field) {
      field.setAttribute("contenteditable", "plaintext-only");
      if (field.innerText !== contents) field.innerText = contents;
    }
  }, [contents]);
  function edit(field: HTMLSpanElement) {
    const text = field.innerText;
    if (text === contents) return;
    const notes = [...(data?.notes ?? [])];
    notes[0] = { ...notes[0], contents: text };
    setData({ ...data, notes });
  }
  return <div className="Notes">
    <span ref={node} role="textbox" aria-label={t("Notes")} aria-multiline
      onInput={e => { if (!(e.nativeEvent as InputEvent).isComposing) edit(e.currentTarget); }}
      onCompositionEnd={e => edit(e.currentTarget)}
      onBlur={e => edit(e.currentTarget)}
      onKeyDown={e => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          e.currentTarget.blur();
        }
      }} />
  </div>;
}
