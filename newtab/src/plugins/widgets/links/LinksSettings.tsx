import React, { useState } from "react";
import { UiCheck, UiButton, UiInput, UiField, UiSelect, UiActions, UiForm } from "../../../ui";
import { Icon } from "../../../views/shared";
import { t, iconLabel } from "../../../locales/ui";
import icons from "feather-icons/dist/icons.json";
import { defaults, Props, Link, move, destination } from "./types";

function Address({ url, save }: { url: string; save: (url: string) => void }) {
  const [draft, edit] = useState<string>();
  return (
    <UiField>
      URL
      <UiInput
        type="url"
        value={draft ?? url}
        aria-invalid={draft !== undefined}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          if (!destination(raw)) return edit(raw);
          edit(undefined);
          save(raw);
        }}
      />
      {draft !== undefined && <small role="alert">{t("Enter a valid URL")}</small>}
    </UiField>
  );
}
export default function LinksSettings({ data, setData }: Props) {
  const state = { ...defaults, ...data };
  const { links } = state;
  const [address, edit] = useState("");
  const replace = (links: Link[]) => setData({ ...state, links });
  return (
    <div className="LinksSettings">
      <UiField>
        {t("Shortcut columns")}
        <UiInput
          type="number"
          min={1}
          defaultValue={state.columns}
          onChange={(e) => {
            const columns = e.currentTarget.valueAsNumber;
            if (Number.isSafeInteger(columns) && columns > 0) setData({ ...state, columns });
          }}
        />
      </UiField>
      {(["visible", "linkOpenStyle"] as const).map((key) => (
        <UiCheck key={key}>
          <UiInput
            type="checkbox"
            checked={state[key]}
            onChange={(e) => setData({ ...state, [key]: e.currentTarget.checked })}
          />
          {t(key === "visible" ? "Keep shortcuts visible" : "Open shortcuts in a separate tab")}
        </UiCheck>
      ))}
      {links.map((item, i) => {
        const change = (patch: Partial<Link>) =>
          replace(links.map((link, index) => (i === index ? { ...item, ...patch } : link)));
        return (
          <section className="LinkInput" key={i}>
            <hr />
            <UiActions>
              <strong>{i < 9 ? t("Keyboard shortcut") + " " + (i + 1) : t("Shortcut")}</strong>
              <UiButton
                title={t("Move shortcut up")}
                disabled={!i}
                onClick={() => replace(move(links, i, i - 1))}
              >
                <Icon name="arrow-up" />
              </UiButton>
              <UiButton
                title={t("Move shortcut down")}
                disabled={i === links.length - 1}
                onClick={() => replace(move(links, i, i + 1))}
              >
                <Icon name="arrow-down" />
              </UiButton>
              <UiButton title={t("Remove link")} onClick={() => replace(links.filter((_, n) => n !== i))}>
                <Icon name="trash-2" />
              </UiButton>
            </UiActions>
            <Address url={item.url} save={(url) => change({ url })} />
            <UiField>
              {t("Name")} {t("(optional)")}
              <UiInput value={item.name ?? ""} onChange={(e) => change({ name: e.currentTarget.value })} />
            </UiField>
            <UiField>
              {t("Icon")}
              <UiSelect value={item.icon ?? ""} onChange={(e) => change({ icon: e.currentTarget.value })}>
                <option value="">{t("None")}</option>
                <option value="_favicon">{t("Website Icon")}</option>
                <optgroup label="Feather">
                  {Object.keys(icons).map((icon) => (
                    <option key={icon} value={icon}>
                      {iconLabel(icon)}
                    </option>
                  ))}
                </optgroup>
              </UiSelect>
            </UiField>
          </section>
        );
      })}
      <UiForm onSubmit={event => {
        event.preventDefault();
        if (!destination(address)) return;
        replace([...links, {url: address.trim()}]);
        edit("");
      }}>
        <UiField>URL
          <UiInput type="url" placeholder="https://" required value={address}
            onChange={event => edit(event.currentTarget.value)} />
          {address && !destination(address) && <small role="alert">{t("Enter a valid URL")}</small>}
        </UiField>
        <UiButton type="submit" disabled={!destination(address)}>{t("Add link")}</UiButton>
      </UiForm>
    </div>
  );
}
