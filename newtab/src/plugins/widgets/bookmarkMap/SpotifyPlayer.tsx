import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../../locales/ui";
import { UiAsyncState, UiButton, UiCard, UiCheck, UiDialog, UiField, UiInput, UiSurfaceButton } from "../../../ui";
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
  type Patch = Parameters<typeof saveSpotifySetting>[0];
  const clientId = useId(), redirectId = useId();
  const [draft, setDraft] = useState<string>();
  const pending = useRef<Patch>({});
  const [editing, setEditing] = useState<Patch>();
  const [saveFailed, setSaveFailed] = useState(false);
  const saving = Boolean(editing && !saveFailed);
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
    catch (error) {
      setMessage(error instanceof SpotifyError && (error.kind === "rate" || error.kind === "quota")
        ? "Spotify asked us to wait before trying again." : failure);
    }
    finally { setBusy(false); }
  }
  // saveSpotifySetting serializes writes under the same lock in every tab.
  // A stale completion must never discard a newer edit or its retry.
  async function save(patch: Patch) {
    const batch = pending.current = { ...pending.current, ...patch };
    setMessage("");
    setSaveFailed(false);
    setEditing(batch);
    try {
      await saveSpotifySetting(batch);
      if (pending.current === batch) {
        pending.current = {};
        setEditing(undefined);
      }
    } catch {
      if (pending.current === batch) setSaveFailed(true);
    }
  }
  useEffect(() => {
    if (draft !== undefined && settings?.clientId === entered) setDraft(undefined);
  }, [draft, entered, settings?.clientId]);

  return <section className="bm-spotify-settings" aria-label="Spotify">
    <UiCheck>
      <UiInput type="checkbox" checked={editing?.enabled ?? settings?.enabled ?? false} disabled={!settings || busy || failed}
        onChange={event => {
          const enabled = event.currentTarget.checked;
          void save({ enabled });
        }} />
      {t("Show Spotify mini-player at the root")}
    </UiCheck>
    <UiCheck>
      <UiInput type="checkbox" checked={editing?.albumBackground ?? settings?.albumBackground ?? false} disabled={!settings || busy || failed}
        onChange={event => {
          const albumBackground = event.currentTarget.checked;
          void save({ albumBackground });
        }} />
      {t("Use album artwork as the bookmark map background")}
    </UiCheck>
    {failed && <UiAsyncState kind="error" text={t("Could not load Spotify settings.")} retry={t("Try again")} onRetry={retry} />}
    <UiField htmlFor={clientId}>{t("Spotify Client ID")}</UiField>
    <UiInput id={clientId} type="text" value={draft ?? settings?.clientId ?? ""} spellCheck={false} autoComplete="off"
      disabled={!settings || busy || failed} aria-invalid={invalid}
      onChange={event => {
        const value = event.currentTarget.value.trim();
        setDraft(event.currentTarget.value);
        setMessage("");
        if (validSpotifyClient(value)) void save({ clientId: value });
      }}
      onBlur={() => {
        // Briefly empty while replacing a key must not disconnect the account.
        if (!entered && (changed || pending.current.clientId)) void save({ clientId: "" });
      }} />
    {invalid && <p role="status">{t("Enter the 32-character Client ID from the Spotify Dashboard.")}</p>}
    <UiField htmlFor={redirectId}>{t("Redirect URI")}</UiField>
    <UiInput id={redirectId} type="text" value={redirect} readOnly onFocus={event => event.currentTarget.select()} />
    <UiButton className="ui-button-secondary ui-button-compact" data-spotify-connect=""
      disabled={!settings || busy || failed || saving || saveFailed || (!(settings.connected && !changed) && (!entered || invalid || !redirect))}
      onClick={() => {
        if (settings?.connected && !changed) {
          void run(disconnectSpotify, "Could not disconnect Spotify.");
        } else {
          void run(connectSpotify, "Could not connect Spotify. Check the Client ID, redirect URI and account access.");
        }
      }}>
      {t(settings?.connected && !changed ? "Disconnect Spotify" : settings?.requiresLogin && !changed ? "Sign in again" : "Connect Spotify")}
    </UiButton>
    {message && <p role="alert">{t(message)}</p>}
    {saveFailed && <UiAsyncState kind="error" text={t("Could not save the Spotify setting.")} retry={t("Try again")} onRetry={() => void save({})} />}
    {busy && <p role="status">{t("Working…")}</p>}
  </section>;
}

const formatTime = (time: number) => {
  const seconds = Math.floor(time / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
type PlaybackFailure = SpotifyError["kind"] | "controls";
function errorMessage(kind: PlaybackFailure) {
  if (kind === "rate" || kind === "quota") return "Spotify asked us to wait before trying again.";
  if (kind === "permission") return "Spotify denied access to playback. Check your account permissions.";
  if (kind === "controls") return "Playback controls require an authorized Spotify Premium account.";
  if (kind === "device") return "Start playing a song on a Spotify device.";
  return "Could not update Spotify playback.";
}

function SpotifySignIn({ settings, expired, openSettings }: {
  settings: SpotifySettings; expired: boolean; openSettings(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const configured = validSpotifyClient(settings.clientId) && Boolean(spotifyRedirect());
  async function signIn() {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      // The settings watcher remounts the player for the new session. Only
      // playback status is requested, never the previous player command.
      await connectSpotify(settings.session);
    } catch (error) {
      setFailure(error instanceof SpotifyError && (error.kind === "rate" || error.kind === "quota")
        ? errorMessage(error.kind) : "Could not connect Spotify. Check the Client ID, redirect URI and account access.");
    } finally { setBusy(false); }
  }
  return <>
    {failure ? <p role="alert">{t(failure)}</p>
      : expired && <p role="status">{t("Your Spotify session has expired.")}</p>}
    <UiButton className="ui-button-secondary ui-button-compact" disabled={busy} aria-busy={busy}
      onClick={configured ? signIn : openSettings}>
      {t(busy ? "Working…" : expired && configured ? "Sign in again" : "Connect Spotify")}
    </UiButton>
    {failure && configured && <UiButton className="ui-button-compact" onClick={openSettings}>{t("Bookmark map settings")}</UiButton>}
  </>;
}

type AlbumArtwork = { src: string; title: string };

function AlbumImage({ backdrop = false, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { backdrop?: boolean }) {
  const source = useRef<HTMLImageElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = source.current, canvas = preview.current;
    if (!image || !canvas) return;
    let worker: Worker | undefined;
    let timer: number | undefined;
    const cancel = () => {
      window.clearTimeout(timer);
      worker?.terminate();
      worker = undefined;
    };
    const resize = () => {
      cancel();
      canvas.hidden = true;
      const { naturalWidth: sw, naturalHeight: sh } = image;
      if (!sw || !sh || !image.width || !image.height) return;
      // Include the map's parallax overscan, but limit each buffer to about 36 MB.
      const ratio = Math.min(window.devicePixelRatio * (backdrop ? 1.08 : 1),
        Math.sqrt(9_000_000 / (image.width * image.height)));
      const width = Math.round(image.width * ratio), height = Math.round(image.height * ratio);
      if (!width || !height || (width === sw && height === sh)) return;
      const context = canvas.getContext("2d");
      if (!context) return;
      const scale = (backdrop ? Math.max : Math.min)(width / sw, height / sh);
      const draw = (pixels?: ImageData) => {
        canvas.width = width;
        canvas.height = height;
        if (pixels) context.putImageData(pixels, Math.round((width - pixels.width) / 2), Math.round((height - pixels.height) / 2));
        else {
          context.imageSmoothingQuality = "high";
          context.drawImage(image, (width - sw * scale) / 2, (height - sh * scale) / 2, sw * scale, sh * scale);
        }
        canvas.hidden = false;
      };
      if (scale <= 1 || typeof Worker === "undefined") return draw();
      timer = window.setTimeout(() => {
        try {
          const job = worker = new Worker("album-resize.js");
          const finish = (pixels?: ImageData) => {
            if (job !== worker) return;
            cancel();
            draw(pixels);
          };
          job.onmessage = event => finish(event.data);
          job.onerror = () => finish();
          job.postMessage({ src: image.src, width: backdrop ? width : Math.round(sw * scale),
            height: backdrop ? height : Math.round(sh * scale) });
        } catch { cancel(); draw(); }
      }, 100);
    };
    if (image.complete) resize();
    image.addEventListener("load", resize);
    window.addEventListener("resize", resize);
    return () => {
      cancel();
      image.removeEventListener("load", resize);
      window.removeEventListener("resize", resize);
    };
  }, [props.src, backdrop]);
  return <>
    <img ref={source} alt="" referrerPolicy="no-referrer" draggable={false} {...props} />
    <canvas ref={preview} hidden aria-hidden="true" />
  </>;
}

function AlbumViewer({ artwork, close }: { artwork: AlbumArtwork; close(): void }) {
  const [failed, setFailed] = useState(false);
  return <UiDialog onDismiss={close} className="bm-spotify-viewer" aria-label={t("Album artwork")}>
    {failed ? <p role="status">{t("Could not load album artwork.")}</p>
      : <AlbumImage src={artwork.src} alt={artwork.title} onError={() => setFailed(true)} />}
  </UiDialog>;
}

export function AlbumBackdrop({ src, visible, wallpaper }: { src?: string; visible: boolean; wallpaper?: HTMLElement | null }) {
  const [{ current, incoming, failed }, setLayers] = useState<{
    current?: string; incoming?: string; failed?: string;
  }>({});
  useEffect(() => {
    if (!visible || !src) {
      // Allow a failed URL to be retried on the next opening or playback.
      if (failed) setLayers({});
      return;
    }
    if (!wallpaper || incoming || src === failed) return;
    if (src === current) {
      if (failed) setLayers({ current });
      return;
    }
    const image = new Image();
    let canceled = false;
    const ready = () => {
      if (!canceled) setLayers(previous => previous.current && !previous.failed
        ? { current: previous.current, incoming: src }
        : { current: src });
    };
    // Fade back to the wallpaper instead of displaying another track's cover.
    const fail = () => {
      if (!canceled) setLayers({ current, failed: src });
    };
    image.onerror = fail;
    image.referrerPolicy = "no-referrer";
    image.onload = () => {
      if (typeof image.decode === "function") void image.decode().then(ready, fail);
      else ready();
    };
    image.src = src;
    return () => { canceled = true; image.onload = null; image.onerror = null; };
  }, [src, visible, current, incoming, failed, wallpaper]);
  if (!wallpaper) return null;
  // Share the normal background's transform, dimming and blur while the map is open.
  return createPortal(
    <div className="bm-spotify-backdrop" aria-hidden="true" data-visible={Boolean(visible && src && current && !failed)}
      onTransitionEnd={event => {
        if (event.target !== event.currentTarget || event.propertyName !== "opacity") return;
        if (!src) setLayers({});
        else if (failed) setLayers({ failed });
      }}>
      {[current, incoming].filter((url): url is string => Boolean(url)).map(url => (
        <AlbumImage key={url} src={url} backdrop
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

// Keep one preview shared by new tabs. Only recent confirmed polls can replace a request.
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
const sharedLocks = () => (globalThis.navigator as Navigator & {
  locks?: { request<T>(name: string, action: () => Promise<T>): Promise<T> };
})?.locks;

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

async function savePreview(settings: SpotifySettings, track: SpotifyTrack | null, started: number, confirmed = true) {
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
    localStorage.setItem(previewKey, JSON.stringify({ session: settings.session, started, track, confirmed }));
    if (!artwork || (sameAlbum && localStorage.getItem(imageKey + ".url") === artwork)) return;
    // Coalesce concurrent updates here and recheck the cache after another tab releases the lock.
    const key = settings.session + ":" + artwork;
    if (pendingArtwork.has(key)) return;
    pendingArtwork.add(key);
    try {
      const load = () => cacheArtwork(settings.session, artwork);
      const locks = sharedLocks();
      if (locks) await locks.request(imageKey, load);
      else await load();
    } finally { pendingArtwork.delete(key); }
  } catch { /* Playback also works without storage or a cached image. */ }
}

async function pollPlayback(settings: SpotifySettings, signal: AbortSignal, force: boolean) {
  const locks = sharedLocks();
  async function read() {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (locks && !force) {
      try {
        const saved = JSON.parse(localStorage.getItem(previewKey) || "null");
        const age = Date.now() - saved?.started;
        if (saved?.session === settings.session && saved.confirmed && age >= 0 && age < 5000) {
          if (saved.track === null) return null;
          const track = readPreview(settings);
          if (track) return track;
        }
      } catch { /* Storage is optional. */ }
    }
    const started = Date.now();
    const playback = await spotifyPlayback(signal, settings.session);
    // The preview is written synchronously before the optional artwork download.
    if (!signal.aborted) void savePreview(settings, playback, started);
    return playback;
  }
  return locks ? locks.request(previewKey, read) : read();
}

function SpotifyTimeline({ track, active }: { track: SpotifyTrack; active: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active || !track.playing) return;
    let ticker: ReturnType<typeof setInterval> | undefined;
    const update = () => {
      clearInterval(ticker);
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      ticker = setInterval(() => setNow(Date.now()), 500);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(ticker);
      document.removeEventListener("visibilitychange", update);
    };
  }, [active, track.playing, track.sampledAt]);
  const progress = Math.min(track.duration, track.progress + (track.playing ? Math.max(0, now - track.sampledAt) : 0));
  return <div className="bm-spotify-timeline">
    <span aria-hidden="true">{formatTime(progress)}</span>
    <progress aria-label={t("Spotify track progress")} value={progress} max={track.duration} />
    <span aria-hidden="true">{formatTime(track.duration)}</span>
  </div>;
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
  const [error, setError] = useState<PlaybackFailure>();
  const [busy, setBusy] = useState(false);
  const command = useRef<(value: SpotifyCommand) => void>();
  const retry = useRef<() => void>();
  useEffect(() => {
    if (!settings.connected || !listening) {
      setTrack(undefined);
      setError(undefined);
      return;
    }
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: AbortController | undefined, commandPending = false;
    const stop = () => {
      clearTimeout(timer);
      running?.abort();
      running = undefined;
      commandPending = false;
    };
    const schedule = (delay: number, force = false) => {
      if (document.visibilityState !== "hidden") timer = setTimeout(() => poll(force), Math.min(delay, 2147483647));
    };
    const failed = (reason: unknown, signal: AbortSignal, control = false) => {
      if (signal.aborted) return;
      const kind = reason instanceof SpotifyError ? reason.kind : "network";
      setError(control && kind === "permission" ? "controls" : kind);
      if (reason instanceof SpotifyError) {
        // Playback status may still be readable when controls are forbidden.
        if (control && kind === "permission") { schedule(15000); return; }
        if (reason.kind === "auth" || reason.kind === "permission") {
          setTrack(undefined);
          void savePreview(settings, null, Date.now(), false);
          return;
        }
        if (reason.kind === "rate" || reason.kind === "quota") { schedule(Math.max(reason.retryAt - Date.now(), 1000)); return; }
      }
      schedule(15000);
    };
    const poll = async (force = false) => {
      if (running || document.visibilityState === "hidden") return;
      const controller = new AbortController();
      const { signal } = controller;
      running = controller;
      try {
        const playback = await pollPlayback(settings, signal, force);
        if (signal.aborted) return;
        setTrack(playback);
        setError(undefined);
        schedule(playback?.playing ? 10000 : 15000);
      } catch (reason) { failed(reason, signal); }
      finally { if (running === controller) running = undefined; }
    };
    retry.current = () => { clearTimeout(timer); void poll(true); };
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
          setError(undefined);
          if (value === "pause" || value === "play") {
            const time = Date.now();
            setTrack(previous => previous && {
              ...previous,
              progress: Math.min(previous.duration,
                previous.progress + (previous.playing ? Math.max(0, time - previous.sampledAt) : 0)),
              playing: value === "play",
              sampledAt: time,
            });
          }
          schedule(550, true);
        }
      }, reason => failed(reason, signal, true)).finally(() => {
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


  const toggle: SpotifyCommand = track?.playing ? "pause" : "play";
  const disabled = busy || Boolean(error);
  const artwork = track?.artwork && { src: track.artwork, title: track.title };
  const openArtwork = artwork ? () => setViewer(artwork) : undefined;
  const cover = track && <>
    <Icon name="music" size={18} />
    {track.cover && <AlbumImage src={image ?? track.cover} width={44} height={44}
      onError={event => { event.currentTarget.hidden = true; }} key={image ?? track.cover} />}
  </>;
  return <>
    {showPlayer && <UiCard as="section" className="bm-spotify" aria-label="Spotify">
      {!track && <header className="bm-spotify-brand">Spotify</header>}
      {!settings.connected || error === "auth" ? <SpotifySignIn settings={settings}
        expired={settings.requiresLogin || error === "auth"} openSettings={openSettings} /> : <>
        {track ? <>
          <div className="bm-spotify-track">
            {openArtwork ? <UiSurfaceButton className="bm-spotify-cover" onClick={openArtwork}
              aria-label={t("View album artwork")} title={t("View album artwork")}>{cover}</UiSurfaceButton>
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
          <SpotifyTimeline track={track} active={active && showPlayer && settings.connected} />
        </> : !error && <p role="status">{t(track === undefined ? "Loading Spotify playback…" : "Start playing a song on a Spotify device.")}</p>}
        {error && <p role="status">{t(errorMessage(error))}{" "}
          {(error === "permission" || error === "controls") &&
            <UiButton className="ui-button-compact" onClick={openSettings}>{t("Bookmark map settings")}</UiButton>}
          {(error === "network" || error === "device") &&
            <UiButton className="ui-button-compact" onClick={() => retry.current?.()}>{t("Try again")}</UiButton>}
        </p>}
      </>}
    </UiCard>}
    {showPlayer && viewer && <AlbumViewer artwork={viewer} close={() => setViewer(undefined)} />}
  </>;
}
