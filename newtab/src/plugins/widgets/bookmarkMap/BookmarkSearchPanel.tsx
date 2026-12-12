import React, { useEffect, useId, useMemo, useRef } from "react";
import { t } from "../../../locales/ui";
import { Icon } from "../../../views/shared";
import { Bookmark, BookmarkSnapshot, pathTo, useOpenCounts } from "./browserBookmarks";
import { BookmarkFavicon, FolderIcon, bookmarkTitle, preventMiddleAutoScroll } from "./bookmarkPresentation";

function normalizeSearch(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

type SearchResult = { id: string; node?: Bookmark };

export function useBookmarkSearchResults(data: BookmarkSnapshot, query?: string) {
  const counts = useOpenCounts();
  const top = data.root.id;
  const searchIndex = useMemo(() => Array.from(data.nodes.values())
    .filter(node => node.id !== top)
    .sort((a, b) => Number(a.url === undefined) - Number(b.url === undefined))
    .map(node => ({
      node,
      text: normalizeSearch(`${bookmarkTitle(node)} ${node.url ?? ""}`),
    })), [data, top]);
  return useMemo(() => {
    if (!query?.trim()) return [];
    const text = normalizeSearch(query.trim());
    const terms = text.split(/\s+/);
    const results: SearchResult[] = text ? searchIndex
      .filter(entry => terms.every(term => entry.text.includes(term)))
      .map(({ node }) => ({ id: node.id, node }))
      .sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0)) : [];
    results.splice(Math.ceil(results.length / 2), 0, { id: "google-search" });
    return results;
  }, [query, searchIndex, counts]);
}

export function BookmarkSearchPanel({ data, query, results, selectedIndex, faviconRevision, searchButton,
  searchInput, selectedResult, startSearch, closeSearch, onQueryChange, onSelect, onLocate, onOpen }: {
  data: BookmarkSnapshot;
  query?: string;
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
  // Crossing other rows on the way to Locate must not change the selection.
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
  const cancelHover = () => clearTimeout(hoverTimer.current);
  useEffect(() => cancelHover, [results, selectedIndex]);
  const resultsId = useId();
  const resultId = (index: number) => `${resultsId}-${index}`;
  return (
    <div className="bm-search">
      <button type="button" className="bm-search-trigger bm-icon-button ui-button ui-button-secondary" ref={searchButton} hidden={searching}
        aria-label={t("Search bookmarks")} aria-keyshortcuts="F" title={t("Search bookmarks")} onClick={startSearch}>
        <Icon name="search" size={17} />
      </button>
      {searching && <div className="bm-search-panel ui-card">
        <div className="bm-search-field">
          <Icon name="search" size={17} />
          <input ref={searchInput} type="text" role="combobox" aria-label={t("Search bookmarks")}
            aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={resultsId}
            aria-activedescendant={selectedIndex >= 0 ? resultId(selectedIndex) : undefined}
            placeholder={t("Search bookmarks")} value={query} onChange={event => onQueryChange(event.target.value)} />
          <button type="button" className="bm-icon-button ui-button ui-button-secondary" aria-label={t("Close search")} onClick={() => closeSearch()}>
            <Icon name="x" size={17} />
          </button>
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
              onMouseDown={preventMiddleAutoScroll}
              onAuxClick={event => { if (event.button === 1) onOpen(node, true); }}>
              {node ? <>
                {node.url === undefined ? <FolderIcon appearance={data.styles.get(node.id)} /> : <BookmarkFavicon url={node.url} revision={faviconRevision} />}
                <span><strong>{bookmarkTitle(node)}</strong><small>{folders?.join(" › ") || t("Bookmark root")}</small></span>
              </> : <>
                <Icon name="search" size={17} />
                <span><strong>{t("Search Google for")} «{query}»</strong></span>
              </>}
            </li>;
          })}
        </ul>
        {results[selectedIndex]?.node && <button type="button" className="bm-locate ui-button ui-button-secondary"
          aria-describedby={resultId(selectedIndex)} onClick={onLocate}>
          <Icon name="crosshair" size={16} /> {t("Locate on map")}
        </button>}
      </div>}
    </div>
  );
}
