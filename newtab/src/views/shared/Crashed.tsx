import React from "react";
import { t } from "../../locales/ui";
import { UiAsyncState } from "../../ui";

export default function PluginFailure() {
  return <UiAsyncState kind="error" text={t("This dashboard item could not be displayed.")} />;
}
