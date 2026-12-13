/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiAsyncState } from "../../ui";
import { t } from "../../locales/ui";
import Modal from "./modal/Modal";

export default function StoreError({ onClose }: { onClose(): void }) {
  return <Modal title={t("Storage Error")} onClose={onClose}>
    <UiAsyncState kind="error" text={t("The new tab could not read or write its settings.")}
      detail={t("Check available storage and browser permissions. Export your layout before closing this tab.")} />
  </Modal>;
}
