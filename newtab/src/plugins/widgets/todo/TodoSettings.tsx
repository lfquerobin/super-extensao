import React from "react";
import { UiInput, UiField } from "../../../ui";
import { t } from "../../../locales/ui";
import { Props, defaultData } from "./types";

export default function TodoSettings({ data, setData }: Props) {
  const options = { ...defaultData, ...data };
  return (
    <div className="TodoSettings">
      <UiField>
        {t("Task limit (0 for all)")}
        <UiInput
          type="number"
          min={0}
          defaultValue={options.show}
          onChange={(e) => {
            const show = e.currentTarget.valueAsNumber;
            if (Number.isSafeInteger(show) && show >= 0) setData({ ...options, show });
          }}
        />
      </UiField>
      <UiField>
        {t("Key for adding a task")}
        <UiInput
          maxLength={1}
          value={options.keyBind ?? "T"}
          onChange={(e) => setData({ ...options, keyBind: e.currentTarget.value })}
        />
      </UiField>
    </div>
  );
}
