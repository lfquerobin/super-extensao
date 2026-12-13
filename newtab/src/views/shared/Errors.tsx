/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { ErrorContext } from "../../contexts/error";
import { t } from "../../locales/ui";
import { UiAsyncState, UiStack } from "../../ui";
import Modal from "./modal/Modal";

export default function Errors({ onClose }: { onClose(): void }) {
  const log = React.useContext(ErrorContext);
  return <Modal title={t("Errors")} onClose={onClose}>
    <UiStack className="Settings">
      {log.errors.map(({ message }, index) => <UiAsyncState key={index} kind="error" text={message} />)}
    </UiStack>
  </Modal>;
}
