import React, { useEffect, useId, useMemo, useRef } from "react";
import { t } from "../../../locales/ui";
import { UiButton, UiCard } from "../../../ui";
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

function normalizeSearch(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

type SearchResult = { id: string; node?: Bookmark };

export function useBookmarkSearchResults(data: BookmarkSnapshot, query: string | undefined, googleOnly: boolean) {
  const counts = useOpenCounts();
  const top = data.root.id;
  const searchIndex = useMemo(() => Array.from(data.nodes.values())
    .filter(node => node.id !== top)
    .sort((a, b) => Number(a.url === undefined) - Number(b.url === undefined))
    .map(node => {
      const title = normalizeSearch(bookmarkTitle(node).trim());
      return { node, title, text: `${title} ${normalizeSearch(node.url ?? "")}` };
    }), [data, top]);
  return useMemo(() => {
    if (!query?.trim()) return [];
    const text = normalizeSearch(query.trim());
    const terms = text.split(/\s+/);
    const results: SearchResult[] = !googleOnly && text ? searchIndex
      .filter(entry => terms.every(term => entry.text.includes(term)))
      .map(({ node, title }) => ({
        id: node.id, node,
        priority: title === text ? 2 : title.startsWith(text) ? 1 : 0,
      }))
      .sort((a, b) => b.priority - a.priority || (counts[b.id] ?? 0) - (counts[a.id] ?? 0)) : [];
    if (!data.repository) results.splice(Math.ceil(results.length / 2), 0, { id: "google-search" });
    return results;
  }, [query, searchIndex, counts, googleOnly, data.repository]);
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
  onOpen(node: Bookmark | undefined, background?: boolean): void;
}) {
  const searching = query !== undefined;
  const label = data.repository ? t("Search chapters") : googleOnly ? t("Search Google") : t("Search bookmarks");
  // Crossing other rows on the way to Locate must not change the selection.
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
  const cancelHover = () => clearTimeout(hoverTimer.current);
  useEffect(() => cancelHover, [results, selectedIndex]);
  const resultsId = useId();
  const resultId = (index: number) => `${resultsId}-${index}`;
  return (
    <div className="bm-search">
      <UiButton className="bm-search-trigger bm-icon-button ui-button-secondary" ref={searchButton} hidden={searching}
        aria-label={label} aria-keyshortcuts="F" title={label} onClick={startSearch}>
        <Icon name="search" size={17} />
      </UiButton>
      {searching && <UiCard className="bm-search-panel">
        <div className="bm-search-field">
          {googleOnly ? <GoogleIcon /> : <Icon name="search" size={17} />}
          <input ref={searchInput} type="text" role="combobox" aria-label={label}
            aria-keyshortcuts={data.repository ? undefined : "Tab"}
            aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={resultsId}
            aria-activedescendant={selectedIndex >= 0 ? resultId(selectedIndex) : undefined}
            placeholder={label} value={query} onChange={event => onQueryChange(event.target.value)} />
          <UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close search")} onClick={() => closeSearch()}>
            <Icon name="x" size={17} />
          </UiButton>
        </div>
        <ul id={resultsId} role="listbox" aria-label={t("Search results")} hidden={!results.length}>
          {results.map(({ id, node }, index) => {
            const folders = node && pathTo(data, id).slice(1, -1).map(id => bookmarkTitle(data.nodes.get(id)!));
            const selected = index === selectedIndex;
            return <li key={id} id={resultId(index)} role="option" aria-selected={selected}
              onPointerMove={event => {
                cancelHover();
                if (!selected && event.pointerType === "mouse") {
                  hoverTimer.current = setTimeout(() => onSelect(id), 180);
                }
              }}
              onPointerLeave={cancelHover}
              ref={selected ? selectedResult : undefined} onClick={() => onOpen(node)}
              onMouseDown={googleOnly ? event => event.preventDefault() : preventMiddleAutoScroll}
              onAuxClick={event => { if (event.button === 1) onOpen(node, true); }}>
              {node ? <>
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
