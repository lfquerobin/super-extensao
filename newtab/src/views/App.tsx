/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useIntl } from "react-intl";
import { t } from "../locales/ui";
import { UiContext } from "../contexts/ui";
import { usePushError } from "../contexts/error";
import { dbStorage, cacheStorage } from "../db/state";
import { migrate } from "../db/migrate";
import { subscribe } from "../../engine/events";
import { BookmarkMapProvider } from "../plugins/widgets/bookmarkMap/BookmarkMap";
import { Dashboard } from "./dashboard";
import { Settings } from "./settings";
import Errors from "./shared/Errors";
import StoreError from "./shared/StoreError";

function useStartup() {
  const report = usePushError();
  const [ready, show] = React.useState(false);
  const [issue, warn] = React.useState(false);
  React.useEffect(() => {
    const cleanup: (() => void)[] = [];
    let live = true;
    function notify(text: string, critical: boolean) {
      if (!live) return;
      report({ message: t(text) });
      if (critical) warn(true);
    }
    async function start() {
      // A missing cache still permits a layout without local images.
      const [settings, images] = await Promise.allSettled([dbStorage, cacheStorage]);
      if (!live) return;
      if (settings.status === "rejected") {
        notify("Could not open the new tab settings.", true);
        return;
      }
      cleanup.push(subscribe(settings.value, () => notify("Changes could not be stored. Check available space.", true)));
      if (images.status === "fulfilled") {
        cleanup.push(subscribe(images.value, () => notify("Could not update local images or widget data.", false)));
      } else notify("Local images and cached widgets are unavailable.", false);
      await migrate();
      if (live) show(true);
    }
    start().catch(() => notify("Could not open the new tab settings.", true));
    return () => {
      live = false;
      cleanup.forEach(stop => stop());
    };
  }, [report]);
  return { ready, issue, dismiss: () => warn(false) };
}

export default function NewTab() {
  const { formatMessage } = useIntl();
  const { errors, settings, toggleErrors } = React.useContext(UiContext);
  const startup = useStartup();
  React.useEffect(() => {
    document.title = formatMessage({ id: "app.pageTitle" });
  }, [formatMessage]);
  return <>
    {startup.ready && <BookmarkMapProvider>
      <Dashboard />
      {settings && <Settings />}
    </BookmarkMapProvider>}
    {startup.issue ? <StoreError onClose={startup.dismiss} /> : errors && <Errors onClose={toggleErrors} />}
  </>;
}
