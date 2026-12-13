/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { IntlProvider } from "react-intl";
import { db } from "../db/state";
import { useKey } from "../lib/db/react";
import { messages } from "./locales";
import { setUiLocale, normalizeLocale } from "./ui";

export default function Language({ children }: { children: React.ReactNode }) {
  const [selected, update] = useKey(db, "locale");
  const language = normalizeLocale(selected);
  // The catalog reads the same language when resolving titles during render.
  setUiLocale(language);
  React.useLayoutEffect(() => {
    document.documentElement.setAttribute("lang", language);
    if (selected !== language) update(language);
  }, [language, selected, update]);
  return <IntlProvider messages={messages[language]} locale={language} key={language}>
    {children}
  </IntlProvider>;
}
