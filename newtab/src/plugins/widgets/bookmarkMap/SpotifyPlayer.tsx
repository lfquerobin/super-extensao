import React, { useEffect, useId, useRef, useState } from "react";
import { t } from "../../../locales/ui";
import { UiCheck, UiInput } from "../../../ui";
import { Icon } from "../../../views/shared";
import {
  connectSpotify, disconnectSpotify, readSpotifySettings, saveSpotifySetting, SpotifyCommand,
  spotifyCommand, SpotifyError, spotifyPlayback, spotifyRedirect, SpotifySettings, SpotifyTrack,
  validSpotifyClient, watchSpotifySettings,
} from "./spotify";

export function useSpotifySettings(active: boolean) {
  const [settings, setSettings] = useState<SpotifySettings>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    let disposed = false, revision = 0;
    const load = () => {
      const current = ++revision;
      void readSpotifySettings().then(value => {
        if (disposed || current !== revision) return;
        setSettings(value);
        setFailed(false);
      }, () => {
        if (!disposed && current === revision) setFailed(true);
      });
    };
    const unwatch = watchSpotifySettings(load);
    load();
    return () => { disposed = true; unwatch(); };
  }, [active, attempt]);
  return { settings, failed, retry: () => setAttempt(value => value + 1) };
}

export function SpotifyMapSettings({ settings, failed, retry }: ReturnType<typeof useSpotifySettings>) {
  const clientId = useId(), redirectId = useId();
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const entered = (draft ?? settings?.clientId ?? "").trim();
  const redirect = spotifyRedirect();
  const changed = Boolean(settings && entered !== settings.clientId);
  const invalid = Boolean(entered && !validSpotifyClient(entered));

  async function run(action: () => Promise<unknown>, failure: string) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage(failure); }
    finally { setBusy(false); }
  }
  const savingClient = () => saveSpotifySetting({ clientId: entered });
  useEffect(() => {
    if (draft !== undefined && settings?.clientId === entered) setDraft(undefined);
  }, [draft, entered, settings?.clientId]);

  return <section className="bm-spotify-settings" aria-label="Spotify">
    <UiCheck>
      <UiInput type="checkbox" checked={settings?.enabled ?? false} disabled={!settings || busy || failed}
        onChange={event => {
          const enabled = event.currentTarget.checked;
          void run(() => saveSpotifySetting({ enabled }), "Could not save the Spotify setting.");
        }} />
      {t("Show Spotify mini-player at the root")}
    </UiCheck>
    {failed && <p role="alert">{t("Could not load Spotify settings.")}{" "}
      <button type="button" className="ui-button ui-button-compact" onClick={retry}>{t("Try again")}</button>
    </p>}
    <label htmlFor={clientId}>{t("Spotify Client ID")}</label>
    <UiInput id={clientId} type="text" value={draft ?? settings?.clientId ?? ""} spellCheck={false} autoComplete="off"
      disabled={!settings || busy || failed} aria-invalid={invalid}
      onChange={event => { setDraft(event.currentTarget.value); setMessage(""); }}
      onBlur={event => {
        if ((event.relatedTarget as HTMLElement | null)?.dataset.spotifyConnect !== undefined) return;
        if (changed && !invalid && !busy) void run(savingClient, "Could not save the Spotify setting.");
      }} />
    {invalid && <p role="status">{t("Enter the 32-character Client ID from the Spotify Dashboard.")}</p>}
    <label htmlFor={redirectId}>{t("Redirect URI")}</label>
    <UiInput id={redirectId} type="text" value={redirect} readOnly onFocus={event => event.currentTarget.select()} />
    <button type="button" className="ui-button ui-button-secondary ui-button-compact" data-spotify-connect=""
      disabled={!settings || busy || failed || (!(settings.connected && !changed) && (!entered || invalid || !redirect))}
      onClick={() => {
        if (settings?.connected && !changed) {
          void run(disconnectSpotify, "Could not disconnect Spotify.");
        } else {
          void run(async () => {
            if (changed) await savingClient();
            await connectSpotify();
          }, "Could not connect Spotify. Check the Client ID, redirect URI and account access.");
        }
      }}>
      {t(settings?.connected && !changed ? "Disconnect Spotify" : "Connect Spotify")}
    </button>
    {message && <p role="alert">{t(message)}</p>}
    {busy && <p role="status">{t("Working…")}</p>}
  </section>;
}

const formatTime = (time: number) => {
  const seconds = Math.floor(time / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
function errorMessage(error: unknown) {
  if (error instanceof SpotifyError) {
    if (error.kind === "auth") return "Reconnect Spotify in the map settings.";
    if (error.kind === "rate") return "Spotify asked us to wait before trying again.";
    if (error.kind === "permission") return "Playback controls require an authorized Spotify Premium account.";
    if (error.kind === "device") return "Start playing a song on a Spotify device.";
  }
  return "Could not update Spotify playback.";
}

export function SpotifyMiniPlayer({ settings, openSettings }: { settings: SpotifySettings; openSettings(): void }) {
  const [track, setTrack] = useState<SpotifyTrack | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const command = useRef<(value: SpotifyCommand) => void>();
  const retry = useRef<() => void>();
  useEffect(() => {
    if (!settings.connected) return;
    let timer: ReturnType<typeof setTimeout> | undefined, ticker: ReturnType<typeof setInterval> | undefined;
    let running: AbortController | undefined, commandPending = false;
    const stop = () => {
      clearTimeout(timer);
      clearInterval(ticker);
      running?.abort();
      running = undefined;
      commandPending = false;
    };
    const schedule = (delay: number) => {
      if (document.visibilityState !== "hidden") timer = setTimeout(poll, delay);
    };
    const failed = (reason: unknown, signal: AbortSignal, retryPoll = true) => {
      if (signal.aborted) return;
      setError(errorMessage(reason));
      if (reason instanceof SpotifyError) {
        if (reason.kind === "auth" || reason.kind === "permission") return;
        if (reason.kind === "rate") { schedule(Math.max(reason.retryAt - Date.now(), 1000)); return; }
      }
      if (retryPoll) schedule(15000);
    };
    const poll = async () => {
      if (running || document.visibilityState === "hidden") return;
      const controller = new AbortController();
      const { signal } = controller;
      running = controller;
      try {
        const playback = await spotifyPlayback(signal, settings.session);
        if (signal.aborted) return;
        setTrack(playback);
        setNow(Date.now());
        setError("");
        schedule(playback?.playing ? 10000 : 15000);
      } catch (reason) { failed(reason, signal); }
      finally { if (running === controller) running = undefined; }
    };
    retry.current = () => { clearTimeout(timer); void poll(); };
    command.current = value => {
      if (document.visibilityState === "hidden" || commandPending) return;
      commandPending = true;
      clearTimeout(timer);
      running?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      running = controller;
      setBusy(true);
      void spotifyCommand(value, signal, settings.session).then(() => {
        if (!signal.aborted) {
          setError("");
          schedule(550);
        }
      }, reason => failed(reason, signal)).finally(() => {
        if (running === controller) running = undefined;
        if (!signal.aborted) {
          commandPending = false;
          setBusy(false);
        }
      });
    };
    const visible = () => {
      stop();
      setBusy(false);
      if (document.visibilityState === "hidden") return;
      ticker = setInterval(() => setNow(Date.now()), 500);
      void poll();
    };
    document.addEventListener("visibilitychange", visible);
    visible();
    return () => {
      document.removeEventListener("visibilitychange", visible);
      stop();
      command.current = undefined;
      retry.current = undefined;
    };
  }, [settings.connected, settings.session]);

  const progress = track ? Math.min(track.duration, track.progress + (track.playing ? Math.max(0, now - track.sampledAt) : 0)) : 0;
  const toggle: SpotifyCommand = track?.playing ? "pause" : "play";
  const disabled = busy || Boolean(error);
  // Spotify mark from simple-icons/simple-icons, icons/spotify.svg.
  const brand = <svg viewBox="0 0 24 24" fill="#1ed760" aria-hidden="true"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>;
  return <section className="bm-spotify ui-card" aria-label="Spotify">
    {!track && <header className="bm-spotify-brand">{brand}Spotify</header>}
    {!settings.connected ? <button type="button" className="ui-button ui-button-secondary ui-button-compact"
      onClick={openSettings}>{t("Connect Spotify")}</button> : <>
      {track ? <>
        <div className="bm-spotify-track">
          <span className="bm-spotify-cover">
            <Icon name="music" size={18} />
            {track.cover && <img src={track.cover} alt="" width={44} height={44} referrerPolicy="no-referrer"
              onError={event => { event.currentTarget.hidden = true; }} key={track.cover} />}
          </span>
          <span className="bm-spotify-info">
            <a href={track.url} target="_blank" rel="noopener noreferrer" title={track.title}>{track.title}</a>
            <small title={track.artists}>{track.artists}</small>
          </span>
          <div className="bm-spotify-controls">
            {([
              ["previous", "skip-back", "Previous track"],
              [toggle, toggle, track.playing ? "Pause playback" : "Resume playback"],
              ["next", "skip-forward", "Next track"],
            ] as const).map(([value, icon, label]) => <button className={`ui-button ui-button-compact${value === toggle ? " bm-spotify-play" : ""}`}
              key={icon === "play" || icon === "pause" ? "toggle" : icon} type="button" disabled={disabled}
              aria-label={t(label)} title={t(label)} onClick={() => command.current?.(value)}>
              <Icon name={icon} size={15} />
            </button>)}
          </div>
        </div>
        <div className="bm-spotify-timeline">
          <span aria-hidden="true">{formatTime(progress)}</span>
          <progress aria-label={t("Spotify track progress")} value={progress} max={track.duration} />
          <span aria-hidden="true">{formatTime(track.duration)}</span>
          {brand}
        </div>
      </> : !error && <p role="status">{t(track === undefined ? "Loading Spotify playback…" : "Start playing a song on a Spotify device.")}</p>}
      {error && <p role="status">{t(error)}{" "}
        {error.startsWith("Reconnect") ? <button type="button" className="ui-button ui-button-compact" onClick={openSettings}>{t("Bookmark map settings")}</button>
          : <button type="button" className="ui-button ui-button-compact" onClick={() => retry.current?.()}>{t("Try again")}</button>}
      </p>}
    </>}
  </section>;
}
