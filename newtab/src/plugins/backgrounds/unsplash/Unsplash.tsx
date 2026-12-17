/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useRotatingCache } from "../../../hooks/useCache";
import { t } from "../../../locales/ui";
import Backdrop from "../../../views/shared/Backdrop";
import { Icon, IconButton } from "../../../views/shared/icons";
import { useProviderImage } from "../shared/useProviderImage";
import { ProviderStatus, useProviderRevision, useProviderRequest } from "../shared/ProviderAccess";
import { buildLink, fetchImages } from "./api";
import { Image, Props, defaultData } from "./types";
import "../shared/online.css";

function referral(link: string) {
  return link + (link.includes("?") ? "&" : "?") + "utm_source=Start&utm_medium=referral&utm_campaign=api-credit";
}

export default function Photos({ data, cache, loader, setCache, setData }: Props) {
  const prefs = { ...defaultData, ...data };
  const { by, collections, featured, search, topics, timeout, paused } = prefs;
  const gallery = cache && Array.isArray(cache.items) ? cache : undefined;
  const revision = useProviderRevision();
  const [failure, fail] = React.useState<unknown>();
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  const { request, verify } = useProviderRequest("unsplash", key => fetchImages(prefs, key), retry);
  const [visible, show] = React.useState<Image>();
  React.useEffect(() => {
    if (timeout === Number.MAX_SAFE_INTEGER)
      setData({ ...prefs, paused: true, timeout: defaultData.timeout });
  }, [timeout]);
  const candidate = useRotatingCache(async () => {
    loader.push();
    fail(null);
    try { return await request(); }
    finally { loader.pop(); }
  }, { cache: gallery, setCache }, paused ? Infinity : timeout * 1000,
  [by, collections, featured, search, topics, revision, attempt], fail);
  const next = candidate ? buildLink(candidate.src) : null;
  const ready = useProviderImage(next, loader, fail, revision + ":" + attempt);
  React.useEffect(() => {
    if (ready && ready === next) show(candidate);
  }, [candidate, next, ready]);

  function move(step: number) {
    if (!gallery) return;
    const cursor = gallery.cursor + step;
    if (gallery.items[cursor]) setCache({ ...gallery, cursor, rotated: Date.now() });
  }
  const credit = visible?.credit;
  const controls = [
    { label: "Previous photo", icon: "arrow-left", run: () => move(-1), enabled: gallery && gallery.cursor > 0 },
    { label: paused ? "Resume photos" : "Pause photos", icon: paused ? "play" : "pause",
      run: () => setData({ ...prefs, paused: !paused }), enabled: true },
    { label: "Next photo", icon: "arrow-right", run: () => move(1), enabled: gallery && gallery.cursor < gallery.items.length - 1 },
  ];
  return <div className="Unsplash fullscreen">
    <Backdrop className="image fullscreen" ready={!!ready}
      style={{ backgroundImage: ready ? "url(" + ready + ")" : undefined }} />
    <ProviderStatus provider="unsplash" error={failure} retry={retry} verify={verify} />
    {credit && <div className="credit">
      <div className="photo">
        <a href={referral(credit.imageLink)} rel="noopener noreferrer">{t("Photo")}</a>,{" "}
        <a href={referral(credit.userLink)} rel="noopener noreferrer">{credit.userName}</a>,{" "}
        <a href={referral("https://unsplash.com/")} rel="noopener noreferrer">Unsplash</a>
      </div>
      <div className="controls">{controls.map(({ label, icon, enabled, run }) =>
        <IconButton key={icon} disabled={!enabled} title={t(label)} aria-label={t(label)} onClick={run}>
          <Icon name={icon} />
        </IconButton>)}</div>
      <div className="location">{credit.location}</div>
    </div>}
  </div>;
}
