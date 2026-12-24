import browser from "webextension-polyfill";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { UiButton, UiField, UiForm, UiInput, UiSelect, UiSurfaceButton, UiSwitch, UiToggle } from "../../../ui";
import { Icon } from "../../../views/shared";
import { t } from "../../../locales/ui";
import { chapters, Entry, github, GitHubError, markdown, relative, repositoryTree, validTree } from "./githubRepository";
import { footnotePreviews } from "./footnotePreview";
import { readingPace, readingPosition, ReadingPosition, restoreReadingPosition, Step, textCounts, updateReadingTail, wheelReading } from "./reading";
import RepositoryShelf, { accessChanged, replaceCredential } from "./RepositoryShelf";
import "./GitHubLibrary.css";

type Target = { repo: string; resume?: string; temporary?: boolean; revision?: string };
type Connection = Target & { token: string };
type Problem = { message: string; credential?: boolean; retry?: boolean };
function problem(reason: unknown): Problem {
  if (reason instanceof GitHubError) {
    switch (reason.kind) {
      case "auth": return { message: t("GitHub rejected this token. Enter a new one."), credential: true };
      case "forbidden": return { message: t("GitHub denied access. Check the repository permissions."), credential: true, retry: true };
      case "missing": return { message: t("GitHub could not find this content. Check the address and access."), credential: true, retry: true };
      case "rate": return { message: t("GitHub reached its request limit. Try again later."), retry: true };
    }
  }
  return { message: t("GitHub is unavailable. Check your connection and try again."), retry: true };
}

function AccessError({error, update, retry}: {error: Problem; update(): void; retry(): void}) {
  const alert = useRef<HTMLDivElement>(null);
  // A long shelf can otherwise leave the recovery action below the viewport.
  useLayoutEffect(() => { alert.current?.scrollIntoView?.({block:"nearest"}); }, [error]);
  return <div className="gh-error ui-notice ui-notice-error" role="alert" ref={alert}>
    {error.message}
    <div className="gh-buttons">
      {error.credential && <UiButton onClick={update}>{t("Update credential")}</UiButton>}
      {error.retry && <UiButton onClick={retry}>{t("Try again")}</UiButton>}
    </div>
  </div>;
}

function CredentialForm({target, busy, submit, cancel}: {
  target: Target; busy: boolean; submit(token: string): void; cancel(): void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return <UiForm className="gh-credential" onSubmit={event => {
    event.preventDefault();
    const token = field.current!.value.trim();
    if (token && !busy) submit(token);
  }}>
    <strong>{target.repo}</strong>
    <UiField>{t("Read-only token for private repositories")}
      <UiInput ref={field} type="password" required pattern=".*\S.*" autoFocus autoComplete="off" maxLength={4096} disabled={busy} />
    </UiField>
    <small>{target.temporary ? t("This token is only used for this session.")
      : t("The saved token will only change after GitHub confirms access.")}</small>
    <div className="gh-buttons">
      <UiButton onClick={cancel}>{t("Cancel")}</UiButton>
      <UiButton type="submit" className="ui-button-primary" disabled={busy}>{t("Verify and continue")}</UiButton>
    </div>
  </UiForm>;
}

type Book = Connection & { entries: Entry[]; offline: boolean; truncated: boolean };

// The shelf unmounts while reading, but a different tab can still replace
// the credential or remove the repository through synchronization.
function watchAccess(connection: Connection, invalidate: () => void, revision = () => connection.revision) {
  if (connection.temporary) return;
  const changed = (changes: Record<string, {newValue?: unknown}>, area: string) => {
    if (area === "local" && accessChanged(connection.repo, changes, revision())) invalidate();
  };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
const prefix = "bm.github.";
const defaults = { theme: "map", size: 20, spacing: 1.8, width: 700, step: "line" as Step,
  proportional: true, focusLines: false, compact: false };
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(prefix + key) || "null") ?? fallback; }
  catch { return fallback; }
}

function useLibraryStorage() {
  const pending = useRef(new Map<string, string>());
  const [status, setStatus] = useState("");
  const writing = useRef(false);
  async function flush() {
    if (writing.current) return;
    writing.current = true;
    try {
      while (pending.current.size) {
        const [key, value] = pending.current.entries().next().value!;
        localStorage.setItem(prefix + key, value);
        await browser.storage.local.set({ [prefix + key]: JSON.parse(value) });
        if (pending.current.get(key) === value) pending.current.delete(key);
      }
      setStatus("");
    } catch { setStatus("failed"); }
    finally { writing.current = false; }
  }
  function save(key: string, value: unknown) {
    pending.current.set(key, JSON.stringify(value));
    flush();
  }
  return { save, notice: status === "failed" ?
    <UiButton role="alert" onClick={() => flush()}>{t("Save failed. Retry")}</UiButton> :
    null };
}

type RepositoryView = { libraryButton: React.ReactNode; tree: ReturnType<typeof repositoryTree>; select(path: string): void; exit(): void };

export default function GitHubLibrary({ active, children }: {
  active: boolean; children(view?: RepositoryView): React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const modal = useRef<HTMLDialogElement & { showModal(): void; close(): void }>(null);
  const ready = (window as Window & { superReaderReady?: Promise<void> }).superReaderReady;
  const [readerReady, setReaderReady] = useState(!ready);
  const [recent, setRecent] = useState(() => ready ? [] : read<string[]>("recent", []));
  useEffect(() => {
    let disposed = false;
    void ready?.then(() => {
      if (disposed) return;
      setRecent(read<string[]>("recent", []));
      setReaderReady(true);
    });
    return () => { disposed = true; };
  }, [ready]);
  useEffect(() => {
    const key = prefix + "recent";
    const update = (changes: Record<string, {newValue?: unknown}>, area: string) => {
      if (area === "local" && key in changes) {
        const value = changes[key].newValue;
        setRecent(Array.isArray(value) ? value.filter(item => typeof item === "string") : []);
      }
    };
    browser.storage.onChanged.addListener(update);
    return () => browser.storage.onChanged.removeListener(update);
  }, []);
  const [request, connect] = useState<Connection & { refresh?: boolean }>();
  const [updated, setUpdated] = useState(false);
  const [book, setBook] = useState<Book>();
  const [error, setError] = useState<Problem>();
  const [recovery, recover] = useState<Target>();
  const [filter, search] = useState("");
  const [path, select] = useState("");
  const [favorites, star] = useState<string[]>([]);
  const [onlyStars, toggle] = useState(false);
  const storage = useLibraryStorage();
  const { save, notice } = storage;
  const list = useMemo(() => chapters(book?.entries || []), [book]);
  const index = useMemo(() => path ? list.findIndex(item => item.path === path) : -1, [list, path]);
  const tree = useMemo(() => book && repositoryTree(book.repo, list), [book, list]);
  const showing = active && (open || !!path);
  function editCredential(target?: Target) {
    // Keep the intended chapter but never prefill or persist the rejected token.
    recover(target && {repo:target.repo,resume:target.resume,temporary:target.temporary,revision:target.revision});
    setOpen(true);
    select("");
    connect(undefined);
    setError(undefined);
  }
  function close() {
    setUpdated(false);
    recover(undefined);
    setOpen(false);
    select("");
    connect(undefined);
    setError(undefined);
  }
  function exit() {
    close();
    setBook(undefined);
    star([]);
  }
  useLayoutEffect(() => {
    if (!active) exit();
  }, [active]);
  useLayoutEffect(() => {
    if (!book) return;
    return watchAccess(book, () => {
      select("");
      setBook(undefined);
      star([]);
    });
  }, [book]);
  useLayoutEffect(() => {
    if (!showing) return;
    const dialog = modal.current!;
    const cancel = (event: Event) => { event.preventDefault(); close(); };
    dialog.addEventListener("cancel", cancel);
    dialog.showModal();
    return () => {
      dialog.removeEventListener("cancel", cancel);
      dialog.close();
    };
  }, [showing]);
  useLayoutEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { repo, token } = request;
    let revision = request.revision;
    const unwatch = watchAccess(request, () => {
      controller.abort();
      connect(undefined);
      setError(undefined);
      recover(undefined);
    }, () => revision);
    setError(undefined);
    setUpdated(false);
    if (!request.refresh) {
      search("");
      toggle(false);
    }
    github(repo, token, "", signal).then(async ({ response, offline }) => {
      const data = await response.json();
      if (!validTree(data)) throw Error("Invalid GitHub tree");
      const { tree, truncated } = data;
      if (signal.aborted) return;
      if (!tree.some((item: Entry) => item.type === "blob" && markdown.test(item.path))) {
        setError({message:t("No matching Markdown files.")});
        return;
      }
      if (request.refresh && offline) {
        setError({message:t("Offline. Could not refresh the repository.")});
        return;
      }
      if (recovery && !request.temporary) {
        try {
          await replaceCredential(repo,token,request.revision,signal,next => { revision = next; });
        } catch {
          if (!signal.aborted) setError({message:t("Could not save. Check the fields and try again.")});
          return;
        }
        if (signal.aborted) return;
      }
      setBook({ ...request, revision, entries: tree, offline, truncated });
      if (request.refresh) {
        setUpdated(true);
        connect(undefined);
        return;
      }
      star(read(repo + ":stars", []));
      if (!token && request.temporary) {
        const updated = [repo, ...recent.filter(item => item !== repo)].slice(0, 8);
        setRecent(updated);
        save("recent", updated);
      }
      close();
      if (request.resume && chapters(tree).some(item => item.path === request.resume)) select(request.resume);
    }).catch(reason => {
      if (!signal.aborted) setError(problem(reason));
    });
    return () => { controller.abort(); unwatch?.(); };
  }, [request]);

  const shelf = showing && index < 0;
  const last = shelf && book && read(book.repo + ":last", "");
  const visible = useMemo(() => {
    if (!shelf) return [];
    const query = filter.trim().toLowerCase();
    if (!query && !onlyStars) return list;
    const stars = onlyStars ? new Set(favorites) : undefined;
    return list.filter(item => (!stars || stars.has(item.path)) && item.path.toLowerCase().includes(query));
  }, [shelf, list, filter, onlyStars, favorites]);
  const libraryButton = <UiButton className="bm-icon-button ui-button-secondary" aria-haspopup="dialog"
    aria-label={t("GitHub library")} disabled={!readerReady} onClick={() => setOpen(true)}
    title={(book?.repo || t("GitHub library")) + (book?.offline ? " · Offline" : "")}>
    <Icon name="github" size={17} />
  </UiButton>;
  return <>
    {children(tree && active ? { tree, select, exit, libraryButton } : undefined)}
    {active && <div className="bm-library-trigger">
      {!showing && notice}
      {book ? <UiButton className="bm-icon-button ui-button-secondary" onClick={exit}
        aria-label={t("Back to map")} title={t("Back to map")}>
        <Icon name="arrow-left" size={17} />
      </UiButton> : libraryButton}
    </div>}
    {showing && createPortal(<dialog ref={modal} className="gh-library" data-reading={!!path}
    aria-label={t("GitHub library")}>
    {book && index >= 0 ? <Reader key={path} {...{ book, list, index, select, close, storage }}
      updateCredential={() => editCredential({...book,resume:path})}
      favorite={favorites.includes(path)} onStar={() => {
        const next = favorites.includes(path) ? favorites.filter(p => p !== path) : [...favorites, path];
        star(next);
        save(book.repo + ":stars", next);
      }} /> :
    <section className="gh-shelf">
      <header><Icon name="github" size={22} /><strong>{t("GitHub library")}</strong>
        <UiButton aria-label={t("Close")} onClick={close}><Icon name="x" size={17}/></UiButton></header>
      {recovery ? <CredentialForm target={recovery} busy={!!request && !error}
        submit={token => connect({...recovery,token})} cancel={() => editCredential()} />
        : <RepositoryShelf recent={recent} busy={!!request && !error} active={book?.repo}
        credential={(repo,revision) => editCredential({repo,revision})}
        open={(repo,token,resume,temporary,revision) => connect({repo,token,resume,temporary,revision})}
        forget={repo => {
          if (book?.repo === repo) { setBook(undefined); star([]); }
          if (recent.includes(repo)) {
            const next = recent.filter(item => item !== repo);
            setRecent(next); save("recent",next);
          }
          connect(undefined); setError(undefined);
        }}/>}
      {error && request ? recovery ? <p role="alert">{error.message}</p>
        : <AccessError error={error} update={() => editCredential(request)} retry={() => connect({...request})} />
        : request && <p role="status">{t("Loading…")}</p>}
      {book && (!request || request.refresh) && !recovery && <>
        <div className="gh-repo-summary">
          <strong>{book.repo} · {list.length} Markdown{book.offline && " · Offline"}</strong>
          <UiButton disabled={!!request && !error} aria-label={t("Refresh repository")}
            onClick={() => connect({repo:book.repo, token:book.token, temporary:book.temporary, revision:book.revision, refresh:true})}>
            {t("Refresh")}
          </UiButton>
        </div>
        {updated && !book.truncated && <small role="status">{t("Repository up to date.")}</small>}
        {book.truncated && <p role="alert">{t("GitHub returned a partial file list.")}</p>}
        {last && list.some(item => item.path === last) &&
          <UiButton onClick={() => { close(); select(last); }}>{t("Resume reading")} · {last}</UiButton>}
        <header><UiInput aria-label={t("Search chapters")} placeholder={t("Search chapters")} value={filter}
          onChange={e => search(e.target.value)} />
          <UiButton aria-pressed={onlyStars} aria-label={t("Favorites")} onClick={() => toggle(!onlyStars)}>{onlyStars ? "★" : "☆"}</UiButton></header>
        {!visible.length && <p>{t("No matching Markdown files.")}</p>}
        <nav>{visible.map((item, i) => {
          const folder = item.path.slice(0, item.path.lastIndexOf("/") + 1);
          return <React.Fragment key={item.path}>
            {folder && folder !== visible[i-1]?.path.slice(0, visible[i-1].path.lastIndexOf("/") + 1) && <h4>{folder}</h4>}
            <UiSurfaceButton onClick={() => { close(); select(item.path); }}>{favorites.includes(item.path) && "★ "}{item.path.slice(folder.length)}</UiSurfaceButton>
          </React.Fragment>;
        })}</nav>
      </>}
    </section>}
    {!path && notice}
  </dialog>, document.body)}
  </>;
}

function ReaderPreferences({ settings, onChange }: {
  settings: typeof defaults;
  onChange(next: typeof defaults): void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  function dismiss() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    const options = panel.current!;
    // Measure once per opening. Moving the slider under the pointer reverses small drags.
    const width = options.parentElement!.getBoundingClientRect().width;
    options.style.setProperty("--options-reach", width / 2 + "px");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return <>
    <UiButton ref={button} aria-label={t("Reading preferences")} aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>Aa</UiButton>
    {open && <div className="gh-options" ref={panel} id={id} role="group" aria-labelledby={id + "-title"}>
      <div className="gh-options-heading" id={id + "-title"}>
        <Icon name="sliders" size={16} />{t("Reading preferences")}
      </div>
      <UiButton className="gh-options-close" aria-label={t("Close")} onClick={dismiss}><Icon name="x" size={16} /></UiButton>
      <div className="gh-selects">
        <UiField>{t("Mouse wheel")}
          <UiSelect aria-label={t("Mouse wheel")} value={settings.step}
            onChange={e => onChange({ ...settings, step: e.target.value as Step })}>
            <option value="line">{t("Line")}</option>
            <option value="paragraph">{t("Paragraph")}</option>
          </UiSelect>
        </UiField>
        <UiField>{t("Theme")}
          <UiSelect aria-label={t("Theme")} value={settings.theme}
            onChange={e => onChange({ ...settings, theme: e.target.value })}>
            <option value="map">{t("Map appearance")}</option>
            <option value="dark">{t("Dark theme")}</option>
            <option value="light">{t("Light theme")}</option>
            <option value="sepia">{t("Sepia")}</option>
          </UiSelect>
        </UiField>
      </div>
      <div className="gh-options-heading"><Icon name="type" size={16} />{t("Typography")}</div>
      {([["size", t("Font size"), 14, 36, 1], ["spacing", t("Line spacing"), 1.2, 2.4, .1],
        ["width", t("Text width"), 460, 1000, 20]] as const).map(([field, label, min, max, step]) => {
        if (field === "width" && settings.proportional) return null;
        const value = settings[field];
        const display = field === "spacing" ? value.toFixed(1) : value + " px";
        return <UiField className="gh-adjust" key={field}>
          {label}<span aria-hidden="true">{display}</span>
          <UiInput type="range" {...{ min, max, step, value }} aria-label={label} aria-valuetext={display}
            style={{ "--fill": (value - min) / (max - min) * 100 + "%" } as React.CSSProperties}
            onChange={e => onChange({ ...settings, [field]: Number(e.target.value) })} />
        </UiField>;
      })}
      <UiToggle>
        <span>{t("Proportional width")}<small>{t("Adjust to font size")} · 60 ch</small></span>
        <UiSwitch checked={settings.proportional} onChange={event => onChange({ ...settings, proportional: event.target.checked })} />
      </UiToggle>
      <UiToggle>
        <span>{t("Focus on three lines")}</span>
        <UiSwitch checked={settings.focusLines} onChange={event => onChange({ ...settings, focusLines: event.target.checked })} />
      </UiToggle>
      <UiButton className="gh-reset" onClick={() => onChange(defaults)}>
        <Icon name="rotate-ccw" size={14} />{t("Restore defaults")}
      </UiButton>
    </div>}
  </>;
}

function Reader({ book, list, index, select, close, favorite, onStar, storage, updateCredential }: {
  updateCredential(): void;
  storage: ReturnType<typeof useLibraryStorage>;
  book: Book; list: Entry[]; index: number; select(path: string): void; close(): void;
  favorite: boolean; onStar(): void;
}) {
  const { repo, token } = book;
  const { path, sha } = list[index];
  const area = useRef<HTMLDivElement>(null);
  const [settings, update] = useState(() => {
    const saved = read<Partial<typeof defaults>>("style", {});
    // Before proportional sizing every saved width was a manual choice.
    return { ...defaults, ...saved, proportional: saved.proportional ?? saved.width === undefined };
  });
  const [immersive, setImmersive] = useState(false);
  const immersiveButton = useRef<HTMLButtonElement>(null);
  const [attempt, retry] = useState(0);
  const [state, change] = useState("loading");
  const [failure, fail] = useState<Problem>();
  const { save, notice } = storage;
  const key = repo + ":position:" + path;
  const position = useRef<ReadingPosition>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const urls: string[] = [];
    let observer: IntersectionObserver | undefined;
    const view = area.current!;
    const article = view.querySelector("article")!;
    change("loading");
    fail(undefined);
    Promise.all([github(repo, token, sha, signal), import(/* webpackChunkName: "reader" */ "./renderChapter")])
      .then(async ([{ response, offline }, { renderChapter }]) => {
      const source = await response.text();
      if (signal.aborted) return;
      article.innerHTML = renderChapter(source);
      footnotePreviews(view, article, signal);
      article.querySelectorAll("a").forEach(link => {
        const href = link.getAttribute("href") || "";
        if (/^https?:\/\//i.test(href)) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          return;
        }
        link.onclick = e => {
          e.preventDefault();
          if (href.startsWith("#")) {
            Array.from(article.querySelectorAll("[id]")).find(el => el.id === href.slice(1))?.scrollIntoView();
          } else {
            const next = relative(path, href);
            if (list.some(item => item.path === next)) select(next);
          }
        };
      });
      const images = new Map<string, Promise<string>>();
      let queue = Promise.resolve();
      const loadImage = async (img: HTMLImageElement) => {
        if (signal.aborted) return;
        const file = img.dataset.file || "";
        if (/^https:\/\//i.test(file)) {
          img.referrerPolicy = "no-referrer";
          img.src = file;
          return;
        }
        const name = relative(path, file);
        const target = book.entries.find(item => item.path === name && item.type === "blob");
        if (!target) return;
        try {
          let source = images.get(target.sha);
          if (!source) {
            source = queue.then(async () => {
              if (signal.aborted) return "";
              const result = await github(repo, token, target.sha, signal);
              const blob = await result.response.blob();
              if (signal.aborted) return "";
              const url = URL.createObjectURL(blob);
              urls.push(url);
              return url;
            });
            images.set(target.sha, source);
            queue = source.then(() => {}, () => {});
          }
          const url = await source;
          if (!signal.aborted && url) img.src = url;
        } catch { img.alt ||= t("Image unavailable"); }
      };
      if (typeof IntersectionObserver !== "undefined") {
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) {
            observer?.unobserve(entry.target);
            void loadImage(entry.target as HTMLImageElement);
          }
        }, {root: view, rootMargin: "400px"});
      }
      article.querySelectorAll<HTMLImageElement>("img").forEach(img => {
        if (observer) observer.observe(img);
        else void loadImage(img);
      });
      position.current = read<ReadingPosition | undefined>(key, undefined);
      save(repo + ":last", path);
      change(offline || book.offline ? "offline" : "ready");
    }).catch(reason => { if (!signal.aborted) { change("failed"); fail(problem(reason)); } });
    return () => { controller.abort(); observer?.disconnect(); urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [attempt]);

  const ready = state === "ready" || state === "offline";
  const anchorTop = useRef<number>();
  function capture() {
    const view = area.current;
    // Reuse the original character until the user scrolls. Recapturing each
    // newly wrapped line gradually walks backwards through a long paragraph.
    if (!ready || !view || view.scrollTop === anchorTop.current) return;
    position.current = readingPosition(view, view.querySelector("article")!) ?? position.current;
    anchorTop.current = view.scrollTop;
  }
  function restore(view: HTMLElement, article: HTMLElement) {
    restoreReadingPosition(view, article, position.current);
    anchorTop.current = view.scrollTop;
  }
  function changeSettings(next: typeof defaults) {
    capture();
    update(next);
    save("style", next);
  }
  function toggleImmersive() {
    capture();
    setImmersive(!immersive);
    immersiveButton.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!ready) return;
    const view = area.current!;
    const article = view.querySelector("article")!;
    updateReadingTail(view, article);
    restore(view, article);
  }, [ready, settings, immersive]);
  useEffect(() => {
    if (!ready) return;
    const view = area.current!;
    // The previous chapter’s navigation button may have been unmounted.
    if (document.activeElement === document.body) view.focus({ preventScroll: true });
    return wheelReading(view, view.querySelector("article")!, settings.step, settings.focusLines);
  }, [ready, settings, immersive]);

  // Persist once the wheel animation settles, or immediately on exit.
  useLayoutEffect(() => {
    if (!ready) return;
    const view = area.current!;
    const article = view.querySelector("article")!;
    let pending: number | undefined;
    let width = view.clientWidth, height = view.clientHeight;
    function persist() {
      if (pending === undefined) return;
      window.clearTimeout(pending);
      pending = undefined;
      capture();
      if (position.current) save(key, position.current);
    }
    function schedule() {
      // Chromium can scroll a focused reader before ResizeObserver runs.
      // Neither that adjustment nor our own restore is a new reading position.
      if (view.scrollTop === anchorTop.current || view.clientWidth !== width || view.clientHeight !== height) return;
      window.clearTimeout(pending);
      pending = window.setTimeout(persist, 220);
    }
    view.addEventListener("scroll", schedule);
    window.addEventListener("pagehide", persist);
    // A closing dialog loses its geometry before a pending debounce can run.
    const dialog = view.closest("dialog");
    dialog?.addEventListener("cancel", persist, true);
    dialog?.addEventListener("click", persist, true);
    const resize = new ResizeObserver(() => {
      width = view.clientWidth;
      height = view.clientHeight;
      updateReadingTail(view, article);
      if (pending === undefined && position.current) restore(view, article);
    });
    resize.observe(article);
    resize.observe(view);
    return () => {
      resize.disconnect();
      view.removeEventListener("scroll", schedule);
      window.removeEventListener("pagehide", persist);
      dialog?.removeEventListener("cancel", persist, true);
      dialog?.removeEventListener("click", persist, true);
      persist();
    };
  }, [ready, key]);

  const immersionLabel = immersive ? t("Exit immersive reading") : t("Immersive reading");
  return <section className="gh-reader" data-theme={settings.theme} data-immersive={immersive}
    data-compact={settings.compact} data-focus-lines={settings.focusLines}
    onKeyDown={event => {
      if (immersive && event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        toggleImmersive();
      }
    }}
    style={{ "--reading-width": (settings.proportional ? settings.size * 40 : settings.width) + "px" } as React.CSSProperties}>
    <header>
      <UiButton className="ui-button-secondary" onClick={close}><Icon name="arrow-left" size={16}/>{t("Back to map")}</UiButton>
      <strong title={repo + "/" + path}><small>{repo} / {path.slice(0, path.lastIndexOf("/") + 1)}</small>{path.split("/").pop()}</strong>
      <UiButton aria-label={t("Favorites")} aria-pressed={favorite} onClick={onStar}>{favorite ? "★" : "☆"}</UiButton>
      <UiButton ref={immersiveButton} className="gh-immersive" aria-label={immersionLabel} title={immersionLabel}
        aria-pressed={immersive} onClick={toggleImmersive}>
        <Icon name={immersive ? "minimize" : "maximize"} size={16} />
      </UiButton>
      <ReaderPreferences settings={settings} onChange={changeSettings} />
    </header>
    {state === "loading" && <p role="status">{t("Loading…")}</p>}
    {failure && <AccessError error={failure} update={updateCredential} retry={() => retry(attempt + 1)} />}
    <div className="gh-paper">
      <div className="gh-page" ref={area} tabIndex={0}>
        <article style={{ fontSize: settings.size, lineHeight: settings.spacing,
          maxWidth: settings.proportional ? "60ch" : settings.width }} />
      </div>
      {notice && <div className="gh-notice">{notice}</div>}
    </div>
    <footer>
      {ready && <ReadingInfo repo={repo} path={path} area={area} compact={settings.compact}
        toggle={() => changeSettings({ ...settings, compact: !settings.compact })} />}
      <UiButton disabled={!index} onClick={() => select(list[index-1].path)}>← {t("Previous")}</UiButton>
      <span>{index+1} / {list.length} {state === "offline" && "· Offline"}</span>
      <UiButton disabled={!list[index+1]} onClick={() => select(list[index+1].path)}>{t("Next")} →</UiButton>
    </footer>
  </section>;
}

function ReadingInfo({ area, compact, toggle, repo, path }: {
  repo: string; path: string;
  area: React.RefObject<HTMLDivElement>; compact: boolean; toggle(): void;
}) {
  const [counts, setCounts] = useState({ words: 0, characters: 0 });
  const [progress, setProgress] = useState<{ percent: number; remaining?: number }>({ percent: 0 });
  useEffect(() => {
    try { localStorage.setItem("bm.resume." + repo, JSON.stringify({path, percent:progress.percent, at:Date.now()})); }
    catch { /* Progress preview is optional. */ }
  }, [repo,path,progress.percent]);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const view = area.current!;
    const article = view.querySelector("article")!;
    setCounts(textCounts(article));
    const sample = readingPace();
    const measure = () => {
      const now = Date.now();
      const next = sample(view.scrollTop, view.scrollHeight - view.clientHeight, view.clientHeight,
        now, document.visibilityState !== "hidden");
      setProgress(last => last.percent === next.percent && last.remaining === next.remaining ? last : next);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(article);
    resize.observe(view);
    view.addEventListener("scroll", measure);
    document.addEventListener("visibilitychange", measure);
    return () => {
      resize.disconnect();
      view.removeEventListener("scroll", measure);
      document.removeEventListener("visibilitychange", measure);
    };
  }, [area]);
  useEffect(() => {
    if (!progress.remaining) return;
    setClock(Date.now());
    const id = window.setInterval(() => setClock(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [Boolean(progress.remaining)]);
  const locale = document.documentElement.lang || "pt-BR";
  const { percent, remaining } = progress;
  const finish = remaining && new Date(clock + remaining * 60000).toLocaleTimeString(locale,
    { hour: "2-digit", minute: "2-digit", hour12: false });
  return <div className="gh-stats">
    <progress max={100} value={percent} aria-label={t("Chapter progress")} />
    <UiButton className="gh-details" onClick={toggle} aria-expanded={!compact}>
      <Icon name={compact ? "chevron-up" : "chevron-down"} size={14} />{t("Details")}
    </UiButton>
    <b>{percent}%</b>
    {!compact && <>
      <span>{counts.words.toLocaleString(locale)} {t(counts.words === 1 ? "word" : "words")}</span>
      <span>{counts.characters.toLocaleString(locale)} {t(counts.characters === 1 ? "character" : "characters")}</span>
    </>}
    <span className="gh-eta">{percent === 100 ? t("Chapter complete") : remaining
      ? compact ? `~${remaining} min` : `~${remaining} min · ${t("Finish at")} ${finish}` : t("Measuring reading pace…")}</span>
  </div>;
}
