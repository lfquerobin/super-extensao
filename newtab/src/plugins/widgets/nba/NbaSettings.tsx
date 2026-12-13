import React from "react";
import { t } from "../../../locales/ui";
import { UiCheck, UiInput } from "../../../ui";
import type { Props } from "./types";
export default function NbaSettings({ data, setData }: Props) {
  return (
    <UiCheck>
      <UiInput
        type="checkbox"
        checked={data?.displayLogo === true}
        onChange={(event) => setData({ teams: [], ...data, displayLogo: event.currentTarget.checked })}
      />
      {t("Include team logos")}
    </UiCheck>
  );
}
