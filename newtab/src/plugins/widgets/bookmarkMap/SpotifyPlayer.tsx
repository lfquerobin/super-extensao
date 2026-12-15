import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../../locales/ui";
import { UiAsyncState, UiButton, UiCard, UiCheck, UiDialog, UiField, UiInput } from "../../../ui";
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
    <UiCheck>
      <UiInput type="checkbox" checked={settings?.albumBackground ?? false} disabled={!settings || busy || failed}
        onChange={event => {
          const albumBackground = event.currentTarget.checked;
          void run(() => saveSpotifySetting({ albumBackground }), "Could not save the Spotify setting.");
        }} />
      {t("Use album artwork as the bookmark map background")}
    </UiCheck>
    {failed && <UiAsyncState kind="error" text={t("Could not load Spotify settings.")} retry={t("Try again")} onRetry={retry} />}
    <UiField htmlFor={clientId}>{t("Spotify Client ID")}</UiField>
    <UiInput id={clientId} type="text" value={draft ?? settings?.clientId ?? ""} spellCheck={false} autoComplete="off"
      disabled={!settings || busy || failed} aria-invalid={invalid}
      onChange={event => { setDraft(event.currentTarget.value); setMessage(""); }}
      onBlur={event => {
        if ((event.relatedTarget as HTMLElement | null)?.dataset.spotifyConnect !== undefined) return;
        if (changed && !invalid && !busy) void run(savingClient, "Could not save the Spotify setting.");
      }} />
    {invalid && <p role="status">{t("Enter the 32-character Client ID from the Spotify Dashboard.")}</p>}
    <UiField htmlFor={redirectId}>{t("Redirect URI")}</UiField>
    <UiInput id={redirectId} type="text" value={redirect} readOnly onFocus={event => event.currentTarget.select()} />
    <UiButton className="ui-button-secondary ui-button-compact" data-spotify-connect=""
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
    </UiButton>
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

type AlbumArtwork = { src: string; title: string };

function AlbumViewer({ artwork, close }: { artwork: AlbumArtwork; close(): void }) {
  const [failed, setFailed] = useState(false);
  return <UiDialog onDismiss={close} className="bm-spotify-viewer" aria-label={t("Album artwork")}>
    {failed ? <p role="status">{t("Could not load album artwork.")}</p>
      : <img src={artwork.src} alt={artwork.title} referrerPolicy="no-referrer" draggable={false}
        onError={() => setFailed(true)} />}
  </UiDialog>;
}

export function AlbumBackdrop({ src, visible, wallpaper }: { src?: string; visible: boolean; wallpaper?: HTMLElement | null }) {
  const [{ current, incoming }, setLayers] = useState<{ current?: string; incoming?: string }>({});
  useEffect(() => {
    if (!wallpaper || !src || src === current || incoming) return;
    const image = new Image();
    let canceled = false;
    const ready = () => {
      if (!canceled) setLayers(previous => previous.current
        ? { current: previous.current, incoming: src }
        : { current: src });
    };
    image.referrerPolicy = "no-referrer";
    image.onload = () => {
      if (typeof image.decode === "function") void image.decode().then(ready, () => {});
      else ready();
    };
    image.src = src;
    return () => { canceled = true; image.onload = null; };
  }, [src, current, incoming, wallpaper]);
  if (!wallpaper) return null;
  // Share the normal background's transform, dimming and blur while the map is open.
  return createPortal(
    <div className="bm-spotify-backdrop" aria-hidden="true" data-visible={Boolean(visible && src && current)}
      onTransitionEnd={event => {
        if (!src && event.target === event.currentTarget && event.propertyName === "opacity") setLayers({});
      }}>
      {[current, incoming].filter((url): url is string => Boolean(url)).map(url => (
        <img key={url} src={url} alt="" referrerPolicy="no-referrer"
          data-incoming={url === incoming || undefined}
          onAnimationEnd={event => {
            if (event.animationName === "bm-spotify-artwork-in")
              setLayers(previous => previous.incoming === url ? { current: url } : previous);
          }} />
      ))}
    </div>,
    wallpaper,
  );
}

// Keep one preview shared by new tabs. The live poll always remains authoritative.
const previewKey = "bm.spotify.preview.v1";
const imageKey = previewKey + ".image";

function readPreview(settings: SpotifySettings): SpotifyTrack | undefined {
  if (!settings.connected || !settings.session) return;
  try {
    const saved = JSON.parse(localStorage.getItem(previewKey) || "null");
    if (saved?.session !== settings.session) return;
    const track: SpotifyTrack = saved.track;
    if (!track || typeof track.title !== "string" || typeof track.artists !== "string"
      || !Number.isFinite(track.sampledAt) || !Number.isFinite(track.progress)
      || !Number.isFinite(track.duration) || track.duration <= 0 || typeof track.playing !== "boolean"
      || !/^https:\/\/open\.spotify\.com\//.test(track.url)
      || [track.artwork, track.cover].some(url => url && !/^https:\/\/i\.scdn\.co\//.test(url))) return;
    return track;
  } catch { return; }
}

function previewImage(track?: SpotifyTrack): string | undefined {
  try {
    if (!track?.artwork || localStorage.getItem(imageKey + ".url") !== track.artwork) return;
    const data = localStorage.getItem(imageKey);
    if (data && /^data:image\/(jpeg|png|webp|avif);base64,/.test(data)) return data;
  } catch { return; }
}

const pendingArtwork = new Set<string>();

async function cacheArtwork(session: string, artwork: string) {
  const current = () => {
    const latest = JSON.parse(localStorage.getItem(previewKey) || "null");
    return latest?.session === session && latest.track?.artwork === artwork;
  };
  if (!current() || localStorage.getItem(imageKey + ".url") === artwork) return;
  const response = await fetch(artwork, { cache: "force-cache", credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) return;
  const blob = await response.blob();
  if (blob.size > 1500000 || !/^image\/(jpeg|png|webp|avif)$/.test(blob.type)) return;
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  if (!current()) return;
  localStorage.setItem(imageKey, image);
  localStorage.setItem(imageKey + ".url", artwork);
}

async function savePreview(settings: SpotifySettings, track: SpotifyTrack | null, started: number) {
  try {
    let previous;
    try { previous = JSON.parse(localStorage.getItem(previewKey) || "null"); }
    catch { /* Replace an unreadable preview with the live result. */ }
    if (previous?.session === settings.session && previous.started > started) return;
    const artwork = track?.artwork;
    const sameAlbum = artwork && previous?.session === settings.session && previous.track?.artwork === artwork;
    if (!sameAlbum) {
      localStorage.removeItem(imageKey + ".url");
      localStorage.removeItem(imageKey);
    }
    localStorage.setItem(previewKey, JSON.stringify({ session: settings.session, started, track }));
    if (!artwork || (sameAlbum && localStorage.getItem(imageKey + ".url") === artwork)) return;
    // Coalesce concurrent updates here and recheck the cache after another tab releases the lock.
    const key = settings.session + ":" + artwork;
    if (pendingArtwork.has(key)) return;
    pendingArtwork.add(key);
    try {
      const load = () => cacheArtwork(settings.session, artwork);
      const locks = (globalThis.navigator as Navigator & {
        locks?: { request(name: string, action: () => Promise<void>): Promise<void> };
      })?.locks;
      if (locks) await locks.request(imageKey, load);
      else await load();
    } finally { pendingArtwork.delete(key); }
  } catch { /* Playback also works without storage or a cached image. */ }
}

export function SpotifyMiniPlayer({ settings, active, showPlayer, openSettings, onArtwork }: {
  settings: SpotifySettings; active: boolean; showPlayer: boolean; openSettings(): void; onArtwork(src?: string): void;
}) {
  const [preview] = useState(() => {
    const track = active && (showPlayer || settings.albumBackground) ? readPreview(settings) : undefined;
    return { track, image: previewImage(track) };
  });
  const [track, setTrack] = useState<SpotifyTrack | null | undefined>(preview.track);
  const image = track?.artwork === preview.track?.artwork ? preview.image : undefined;
  const [viewer, setViewer] = useState<AlbumArtwork>();
  const listening = showPlayer || settings.albumBackground;
  useEffect(() => {
    if (!active || !showPlayer) setViewer(undefined);
  }, [active, showPlayer]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const command = useRef<(value: SpotifyCommand) => void>();
  const retry = useRef<() => void>();
  useEffect(() => {
    if (!settings.connected || !listening) {
      setTrack(undefined);
      setError("");
      return;
    }
    if (!active) return;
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
        if (reason.kind === "auth" || reason.kind === "permission") {
          setTrack(undefined);
          void savePreview(settings, null, Date.now());
          return;
        }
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
        const started = Date.now();
        const playback = await spotifyPlayback(signal, settings.session);
        if (signal.aborted) return;
        void savePreview(settings, playback, started);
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
          if (value === "pause" || value === "play") {
            const time = Date.now();
            setTrack(previous => previous && {
              ...previous,
              progress: Math.min(previous.duration,
                previous.progress + (previous.playing ? Math.max(0, time - previous.sampledAt) : 0)),
              playing: value === "play",
              sampledAt: time,
            });
            setNow(time);
          }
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
  }, [active, settings.connected, settings.session, listening]);

  const backgroundArtwork = settings.albumBackground && settings.connected && track?.playing
    ? image ?? track.artwork : undefined;
  useEffect(() => { onArtwork(backgroundArtwork); }, [onArtwork, backgroundArtwork]);
  useEffect(() => () => { onArtwork(undefined); }, [onArtwork]);

  const progress = track ? Math.min(track.duration, track.progress + (track.playing ? Math.max(0, now - track.sampledAt) : 0)) : 0;
  const toggle: SpotifyCommand = track?.playing ? "pause" : "play";
  const disabled = busy || Boolean(error);
  const artwork = track?.artwork && { src: track.artwork, title: track.title };
  const openArtwork = artwork ? () => setViewer(artwork) : undefined;
  const cover = track && <>
    <Icon name="music" size={18} />
    {track.cover && <img src={image ?? track.cover} alt="" width={44} height={44} referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.hidden = true; }} key={image ?? track.cover} />}
  </>;
  return <>
    {showPlayer && <UiCard as="section" className="bm-spotify" aria-label="Spotify">
      {!track && <header className="bm-spotify-brand">Spotify</header>}
      {!settings.connected ? <UiButton className="ui-button-secondary ui-button-compact"
        onClick={openSettings}>{t("Connect Spotify")}</UiButton> : <>
        {track ? <>
          <div className="bm-spotify-track">
            {openArtwork ? <button type="button" className="bm-spotify-cover" onClick={openArtwork}
              aria-label={t("View album artwork")} title={t("View album artwork")}>{cover}</button>
              : <span className="bm-spotify-cover">{cover}</span>}
            <span className="bm-spotify-info">
              <a href={track.url} target="_blank" rel="noopener noreferrer" title={track.title}>{track.title}</a>
              <small title={track.artists}>{track.artists}</small>
            </span>
            <div className="bm-spotify-controls">
              {([
                ["previous", "Previous track", "M4 4h2v12H4z M16 4v12L7 10z"],
                [toggle, track.playing ? "Pause playback" : "Resume playback", "M6 3v14l12-7z"],
                ["next", "Next track", "M14 4h2v12h-2z M4 4l9 6-9 6z"],
              ] as const).map(([value, label, path]) => <UiButton className={`ui-button-compact${value === toggle ? " bm-spotify-play" : ""}`}
                key={value === toggle ? "toggle" : value} disabled={disabled}
                aria-label={t(label)} title={t(label)} onClick={() => command.current?.(value)}>
                <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  {value === "pause" ? <>
                    <rect x="4" y="3.5" width="5" height="13" rx="1" />
                    <rect x="11" y="3.5" width="5" height="13" rx="1" />
                  </> : <path d={path} />}
                </svg>
              </UiButton>)}
            </div>
          </div>
          <div className="bm-spotify-timeline">
            <span aria-hidden="true">{formatTime(progress)}</span>
            <progress aria-label={t("Spotify track progress")} value={progress} max={track.duration} />
            <span aria-hidden="true">{formatTime(track.duration)}</span>
          </div>
        </> : !error && <p role="status">{t(track === undefined ? "Loading Spotify playback…" : "Start playing a song on a Spotify device.")}</p>}
        {error && <p role="status">{t(error)}{" "}
          {error.startsWith("Reconnect") ? <UiButton className="ui-button-compact" onClick={openSettings}>{t("Bookmark map settings")}</UiButton>
            : <UiButton className="ui-button-compact" onClick={() => retry.current?.()}>{t("Try again")}</UiButton>}
        </p>}
      </>}
    </UiCard>}
    {showPlayer && viewer && <AlbumViewer artwork={viewer} close={() => setViewer(undefined)} />}
  </>;
}
