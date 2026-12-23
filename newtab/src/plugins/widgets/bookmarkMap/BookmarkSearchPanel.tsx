import browser from "webextension-polyfill";
import { createBloodSearch, getBloodSearchModule, prepareBloodSearch } from "./bloodBatch";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../../../locales/ui";
import { UiButton, UiCard, UiInlineInput } from "../../../ui";
import { Icon } from "../../../views/shared";
import { Bookmark, BookmarkSnapshot, pathTo, useOpenCounts } from "./browserBookmarks";
import { BookmarkFavicon, FolderIcon, bookmarkTitle, preventMiddleAutoScroll } from "./bookmarkPresentation";

function GoogleIcon() {
  // Match Icon's 1em wrapper and the magnifier's painted height (20 of 24 units).
  return <i aria-hidden="true">
    <svg width="17" height="17" viewBox="-1.4 -1.2 26.4 26.4">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.29-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z" />
        <path fill="#FBBC05" d="M5.84 14.1a6.64 6.64 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z" />
        <path fill="#EA4335" d="M12 5.37c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z" />
    </svg>
  </i>;
}

export function normalizeSearch(text: string) {
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase();
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export type SearchResult = { id: string; node?: Bookmark; history?: { title: string; url: string } };

function useHistoryResults(text: string, local: SearchResult[]) {
  const [response, setResponse] = useState<{ text: string; rows: SearchResult[] }>();
  useEffect(() => {
    setResponse(undefined);
    if (!text || !browser.history?.search) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const items = await browser.history.search({ text, startTime: 0, maxResults: 100 });
        if (!active) return;
        items.sort((a, b) => (b.visitCount ?? 0) - (a.visitCount ?? 0)
          || (b.lastVisitTime ?? 0) - (a.lastVisitTime ?? 0));
        const rows: SearchResult[] = [];
        for (const { url, title } of items) {
          if (!url || !/^https?:\/\//i.test(url)) continue;
          rows.push({ id: `history:${url}`, history: { url, title: title?.trim() || url } });
        }
        setResponse({ text, rows });
      } catch {
        // Local matches remain available when history access is denied.
      }
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [text]);

  return useMemo(() => {
    if (response?.text !== text || !response.rows.length) return local;
    const seen = new Set(local.map(row => row.node?.url));
    const results = local.slice();
    for (const row of response.rows) {
      const url = row.history!.url;
      if (seen.has(url)) continue;
      seen.add(url);
      results.push(row);
    }
    return results;
  }, [response, text, local]);
}

type SearchEntry = { id: string; node: Bookmark; title: string; text: string };

function buildSearchIndex(data: BookmarkSnapshot) {
  const links: SearchEntry[] = [], folders: SearchEntry[] = [];
  for (const node of data.nodes.values()) {
    if (node.id === data.root.id) continue;
    const title = normalizeSearch(bookmarkTitle(node).trim());
    const group = node.url === undefined ? folders : links;
    group.push({ id: node.id, node, title, text: `${title} ${normalizeSearch(node.url ?? "")}` });
  }
  // Preserve the original link-first tie break without sorting every node.
  return links.concat(folders);
}

export function useBookmarkSearchResults(data: BookmarkSnapshot, query: string | undefined, googleOnly: boolean) {
  const counts = useOpenCounts();
  // Build only when needed. An idle interval after opening search can absorb
  // the first normalization pass without delaying keyboard focus.
  const searchIndex = useMemo(() => {
    let index: ReturnType<typeof buildSearchIndex> | undefined;
    let prefix = "";
    let matches: SearchEntry[] | undefined;
    let blood: ReturnType<typeof createBloodSearch> | undefined;
    let failed = false;
    return (text = "") => {
      const all = index ??= buildSearchIndex(data);
      if (!text) return all;
      if (matches && prefix === text) return matches;
      // Extending the normalized query can only remove candidates. Keep
      // them in index order, independent of the final ranking or counts.
      const candidates = matches && text.startsWith(prefix) ? matches : all;
      // Only the explicit experiment uses Blood. The original incremental
      // index, ranking, Unicode normalization and history remain authoritative.
      if (typeof window !== "undefined" && !failed && all.length >= 1000) {
        try {
          const module = getBloodSearchModule();
          if (module) {
            blood ??= createBloodSearch(module, all.map(entry => entry.text));
            matches = blood.filter(text).map(i => all[i]);
            prefix = text;
            document.documentElement.dataset.bloodSearch = "active";
            return matches;
          }
        } catch {
          failed = true;
          blood = undefined;
          document.documentElement.dataset.bloodSearch = "fallback";
        }
      }
      const terms = text.split(/\s+/);
      matches = terms.length === 1
        ? candidates.filter(entry => entry.text.includes(text))
        : candidates.filter(entry => terms.every(term => entry.text.includes(term)));
      prefix = text;
      return matches;
    };
  }, [data.nodes, data.root.id]);
  useEffect(() => { if (typeof window !== "undefined") prepareBloodSearch(); }, []);
  const prepare = !googleOnly && query === "" && data.nodes.size >= 1000;
  useEffect(() => {
    if (!prepare || typeof requestIdleCallback !== "function") return;
    const request = requestIdleCallback(() => { searchIndex(); });
    return () => cancelIdleCallback(request);
  }, [prepare, searchIndex]);
  const local = useMemo(() => {
    if (!query?.trim()) return [];
    const text = normalizeSearch(query.trim());
    // Stable priority buckets reuse the index entries. An unvisited list
    // already has the desired tie order, even for a broad first keystroke.
    const exact: SearchEntry[] = [], prefixes: SearchEntry[] = [], other: SearchEntry[] = [];
    if (!googleOnly && text) {
      for (const entry of searchIndex(text)) {
        const group = entry.title === text ? exact : entry.title.startsWith(text) ? prefixes : other;
        group.push(entry);
      }
    }
    const ordered = exact.concat(prefixes, other);
    if (data.repository) return ordered;
    const ranked: SearchEntry[] = [], links: SearchEntry[] = [], folders: SearchEntry[] = [];
    for (const entry of ordered) {
      if (entry.node.url === undefined) folders.push(entry);
      else if (counts[entry.id] > 0) ranked.push(entry);
      else links.push(entry);
    }
    ranked.sort((a, b) => counts[b.id] - counts[a.id]);
    const results: SearchResult[] = ranked.concat(links, folders);
    return results;
  }, [query, searchIndex, counts, googleOnly, data.repository]);
  const results = useHistoryResults(googleOnly || data.repository ? "" : query?.trim() ?? "", local);
  const includeGoogle = !data.repository && Boolean(query?.trim());
  return useMemo<SearchResult[]>(() => includeGoogle ? [...results, { id: "google-search" }] : results,
    [results, includeGoogle]);
}

const rowHeight = 56;
// The list is at most 400px high. Keep extra rows on both sides for scrolling.
const rowsPerWindow = 22;

export function resultWindow(count: number, selectedIndex: number, scrollRow: number) {
  const windowed = count > rowsPerWindow;
  const start = Math.max(0, Math.min(scrollRow - 6, count - rowsPerWindow));
  const indices = Array.from({ length: Math.min(rowsPerWindow, count) }, (_, index) => start + index);
  // Keep the active descendant mounted for assistive technology and scrollIntoView.
  if (selectedIndex >= 0 && selectedIndex < start) indices.unshift(selectedIndex);
  else if (selectedIndex >= start + rowsPerWindow) indices.push(selectedIndex);
  return { windowed, indices };
}

export function BookmarkSearchPanel({ data, query, googleOnly, results, selectedIndex, faviconRevision, searchButton,
  searchInput, selectedResult, startSearch, closeSearch, onQueryChange, onSelect, onLocate, onOpen }: {
  data: BookmarkSnapshot;
  query?: string;
  googleOnly: boolean;
  results: ReturnType<typeof useBookmarkSearchResults>;
  selectedIndex: number;
  faviconRevision: number;
  searchButton: React.RefObject<HTMLButtonElement>;
  searchInput: React.RefObject<HTMLInputElement>;
  selectedResult: React.RefObject<HTMLLIElement>;
  startSearch(): void;
  closeSearch(): void;
  onQueryChange(value: string): void;
  onSelect(id: string): void;
  onLocate(): void;
  onOpen(result: SearchResult, background?: boolean): void;
}) {
  const searching = query !== undefined;
  const label = data.repository ? t("Search chapters") : googleOnly ? t("Search Google") : t("Search bookmarks and history");
  // Crossing other rows on the way to Locate must not change the selection.
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
  const cancelHover = () => clearTimeout(hoverTimer.current);
  useEffect(() => cancelHover, [results, selectedIndex]);
  const resultsId = useId();
  const resultId = (index: number) => `${resultsId}-${index}`;
  const [scrollRow, setScrollRow] = useState(0);
  const { windowed, indices } = resultWindow(results.length, selectedIndex, scrollRow);
  useLayoutEffect(() => {
    if (!windowed) setScrollRow(0);
  }, [windowed]);
  return (
    <div className="bm-search">
      <UiButton className="bm-search-trigger bm-icon-button ui-button-secondary" ref={searchButton} hidden={searching}
        aria-label={label} aria-keyshortcuts="F" title={label} onClick={startSearch}>
        <Icon name="search" size={17} />
      </UiButton>
      {searching && <UiCard className="bm-search-panel">
        <div className="bm-search-field">
          {googleOnly ? <GoogleIcon /> : <Icon name="search" size={17} />}
          <UiInlineInput ref={searchInput} type="text" role="combobox" aria-label={label}
            aria-keyshortcuts={data.repository ? undefined : "Tab"}
            aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={resultsId}
            aria-activedescendant={selectedIndex >= 0 ? resultId(selectedIndex) : undefined}
            placeholder={label} value={query} onChange={event => onQueryChange(event.target.value)} />
          <UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close search")} onClick={() => closeSearch()}>
            <Icon name="x" size={17} />
          </UiButton>
        </div>
        <ul id={resultsId} role="listbox" aria-label={t("Search results")} hidden={!results.length}
          className={windowed ? "bm-search-window" : undefined}
          style={windowed ? { "--bm-results-height": `${results.length * rowHeight}px` } as React.CSSProperties : undefined}
          onScroll={event => {
            cancelHover();
            if (windowed) setScrollRow(Math.floor(event.currentTarget.scrollTop / rowHeight));
          }}>
          {indices.map(index => {
            const { id, node, history } = results[index];
            const folders = node && pathTo(data, id).slice(1, -1).map(id => bookmarkTitle(data.nodes.get(id)!));
            const selected = index === selectedIndex;
            return <li key={id} id={resultId(index)} role="option" aria-selected={selected}
              aria-posinset={index + 1} aria-setsize={results.length}
              style={windowed ? { height: rowHeight, top: index * rowHeight } : undefined}
              onPointerMove={event => {
                cancelHover();
                if (!selected && event.pointerType === "mouse") {
                  hoverTimer.current = setTimeout(() => onSelect(id), 180);
                }
              }}
              onPointerLeave={cancelHover}
              ref={selected ? selectedResult : undefined} onClick={() => onOpen(results[index])}
              onMouseDown={googleOnly ? event => event.preventDefault() : preventMiddleAutoScroll}
              onAuxClick={event => { if (event.button === 1) onOpen(results[index], true); }}>
              {history ? <>
                <BookmarkFavicon url={history.url} revision={faviconRevision} />
                <span><strong>{history.title}</strong><small>{t("History")} · {history.url}</small></span>
              </> : node ? <>
                {node.url === undefined ? <FolderIcon appearance={data.styles.get(node.id)} /> : data.repository ? <Icon name="file-text" size={15} /> : <BookmarkFavicon url={node.url} revision={faviconRevision} />}
                <span><strong>{bookmarkTitle(node)}</strong><small>{folders?.join(" › ") || (data.repository ? data.root.title : t("Bookmark root"))}</small></span>
              </> : <>
                {googleOnly ? <GoogleIcon /> : <Icon name="search" size={17} />}
                <span><strong>{t("Search Google for")} «{query}»</strong></span>
              </>}
            </li>;
          })}
        </ul>
        {results[selectedIndex]?.node && <UiButton className="bm-locate ui-button-secondary"
          aria-describedby={resultId(selectedIndex)} onClick={onLocate}>
          <Icon name="crosshair" size={16} /> {t("Locate on map")}
        </UiButton>}
      </UiCard>}
    </div>
  );
}
