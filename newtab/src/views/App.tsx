import { t } from "../locales/ui";
import React from "react";
import { defineMessages, useIntl } from "react-intl";
import { usePushError } from "../api";
import { UiContext } from "../contexts/ui";
import { migrate } from "../db/migrate";
import { cacheStorage, dbStorage } from "../db/state";
import { Stream } from "../lib";
import { BookmarkMapProvider } from "../plugins/widgets/bookmarkMap/BookmarkMap";
import { Dashboard } from "./dashboard";
import { Settings } from "./settings";
import Errors from "./shared/Errors";
import StoreError from "./shared/StoreError";

const messages = defineMessages({
  pageTitle: {
    id: "app.pageTitle",
    description: "Title in the browser tab.",
    defaultMessage: "New Tab",
  },
});

const App: React.FC = () => {
  // Set page title
  const intl = useIntl();
  React.useEffect(() => {
    document.title = intl.formatMessage(messages.pageTitle);
  }, [intl]);

  // Wait for storage to be ready before displaying
  const [ready, setReady] = React.useState(false);
  const [error, setError] = React.useState(false);

  const pushError = usePushError();
  React.useEffect(() => {
    let disposed = false;
    const handleError =
      (message: string, showError: boolean) => (error: Error) => {
        if (disposed) return;
        pushError({ message });
        console.error(error);
        console.error(t("Caused by:"), error.cause);
        if (showError) setError(true);
      };
    const subscriptions = Promise.all([
      // Config database
      dbStorage
        .then((errors) =>
          Stream.subscribe(
            errors,
            handleError(
              t(
                "Cannot save your settings. You may have hit the maximum storage capacity.",
              ),
              true,
            ),
          ),
        )
        .catch(
          handleError(
            t(
              "Cannot open settings storage. Your settings cannot be loaded or saved.",
            ),
            true,
          ),
        ),
      // Cache database
      cacheStorage
        .then((errors) =>
          Stream.subscribe(
            errors,
            handleError(
              t("Cannot save cache. Start up performance may be degraded."),
              false,
            ),
          ),
        )
        .catch(
          handleError(
            t("Cannot open cache. Start up performance may be degraded."),
            false,
          ),
        ),
    ]);

    // Storage is ready
    subscriptions
      .then(async () => {
        if (disposed) return;
        await migrate();
        if (!disposed) setReady(true);
      })
      .catch(
        handleError(
          t(
            "Cannot open settings storage. Your settings cannot be loaded or saved.",
          ),
          true,
        ),
      );

    return () => {
      disposed = true;
      subscriptions.then(([dbSub, cacheSub]) => {
        if (dbSub) dbSub();
        if (cacheSub) cacheSub();
      });
    };
  }, [pushError]);

  const { errors, settings, toggleErrors } = React.useContext(UiContext);

  return (
    <>
      {ready && <BookmarkMapProvider>
        <Dashboard />
        {settings && <Settings />}
      </BookmarkMapProvider>}
      {errors ? <Errors onClose={toggleErrors} /> : null}
      {error ? <StoreError onClose={() => setError(false)} /> : null}
    </>
  );
};

export default App;
