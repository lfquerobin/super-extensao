/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiField, UiInput, UiNote, UiStack } from "../../ui";
import { t } from "../../locales/ui";
import { useObjectUrl } from "../../hooks/useObjectUrl";
import Backdrop from "../../views/shared/Backdrop";
import { IconButton, RemoveIcon } from "../../views/shared/icons";
import { API } from "../types";
import { Data as Blend, defaultData as blend } from "../backgrounds/gradient/types";
import "./local.css";

type Solid = { colour: string };
const solid = { colour: "#3498db" };

function swatch(label: string, value: string, update: (color: string) => void) {
  return <UiField>{t(label)}
    <UiInput type="color" value={value} onChange={e => update(e.currentTarget.value)} />
  </UiField>;
}

export function SolidFill({ data }: API<Solid>) {
  return <div className="Colour fullscreen" style={{ backgroundColor: data?.colour ?? solid.colour }} />;
}

export function SolidPanel({ data, setData }: API<Solid>) {
  return swatch("Colour", data?.colour ?? solid.colour, colour => setData({ ...data, colour }));
}

export function BlendFill({ data }: API<Blend>) {
  const { angle, from, to, type } = { ...blend, ...data };
  const backgroundImage = type === "radial-gradient"
    ? "radial-gradient(" + from + ", " + to + ")"
    : "linear-gradient(" + angle + "deg, " + from + ", " + to + ")";
  return <div className="Gradient fullscreen" data-uniform={from === to || undefined} style={{ backgroundImage }} />;
}

export function BlendPanel({ data, setData }: API<Blend>) {
  const current = { ...blend, ...data };
  const [draft, setDraft] = React.useState(String(current.angle));
  React.useEffect(() => setDraft(String(current.angle)), [current.angle]);
  return <UiStack>
    {swatch("From Colour", current.from, from => setData({ ...current, from }))}
    {swatch("To Colour", current.to, to => setData({ ...current, to }))}
    <UiField>{t("Angle (0-360)")}
      <UiInput type="number" step="any" min={0} max={360} required value={draft}
        onBlur={() => setDraft(String(current.angle))}
        onChange={({ currentTarget: field }) => {
          setDraft(field.value);
          if (field.validity.valid && Number.isFinite(field.valueAsNumber))
            setData({ ...current, angle: field.valueAsNumber });
        }} />
    </UiField>
  </UiStack>;
}

type Gallery = API<unknown, Blob[]>;
export function LocalPhoto({ cache }: Gallery) {
  const count = cache?.length ?? 0;
  const index = React.useMemo(() => Math.floor(Math.random() * count), [count]);
  const src = useObjectUrl(cache?.[index]);
  return src ? <Backdrop className="Image fullscreen" style={{ backgroundImage: "url(" + src + ")" }} />
    : <div className="Image default fullscreen" />;
}

function Preview({ photo, remove }: { photo: Blob; remove(): void }) {
  const src = useObjectUrl(photo);
  return <div className="photo-preview">
    {src && <img alt="" src={src} />}
    <IconButton title={t("Remove image")} aria-label={t("Remove image")} onClick={remove}><RemoveIcon /></IconButton>
  </div>;
}

export function PhotoPanel({ cache = [], setCache }: Gallery) {
  return <UiStack className="ImageSettings">
    <UiField>{t("Upload Images")}
      <UiInput type="file" multiple accept="image/*" onChange={({ currentTarget }) => {
        const selected = Array.from(currentTarget.files ?? []);
        currentTarget.value = "";
        if (selected.length) setCache([...cache, ...selected]);
      }} />
    </UiField>
    <div className="photo-grid">
      {cache.map((photo, i) => <Preview key={i} photo={photo}
        remove={() => setCache([...cache.slice(0, i), ...cache.slice(i + 1)])} />)}
    </div>
    {cache.some(file => file.size > 2 ** 21) && <UiNote>{t("Large files can slow down this tab.")}</UiNote>}
    <UiNote>{t("Photos stay on this device unless image sync is enabled.")}</UiNote>
  </UiStack>;
}
