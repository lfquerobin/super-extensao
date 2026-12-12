import React, { useEffect, useId, useMemo, useRef } from "react";
import { t } from "../../../locales/ui";
import { Icon } from "../../../views/shared";
import { Bookmark, BookmarkSnapshot, pathTo } from "./browserBookmarks";
import { BookmarkFavicon, FolderIcon, bookmarkTitle, preventMiddleAutoScroll } from "./bookmarkPresentation";

function normalizeSearch(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function useBookmarkSearchResults(data: BookmarkSnapshot, query?: string) {
  const top = data.root.id;
  const searchIndex = useMemo(() => Array.from(data.nodes.values())
    .filter(node => node.id !== top)
    .sort((a, b) => Number(a.url === undefined) - Number(b.url === undefined))
    .map(node => ({
      node,
      text: normalizeSearch(`${bookmarkTitle(node)} ${node.url ?? ""}`),
    })), [data, top]);
  return useMemo(() => {
    const text = normalizeSearch(query?.trim() ?? "");
    if (!text) return [];
    const terms = text.split(/\s+/);
    return searchIndex.filter(entry => terms.every(term => entry.text.includes(term)));
  }, [query, searchIndex]);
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
  onOpen(node: Bookmark, background?: boolean): void;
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
          {results.map(({ node }, index) => {
            const folders = pathTo(data, node.id).slice(1, -1).map(id => bookmarkTitle(data.nodes.get(id)!));
            const selected = index === selectedIndex;
            return <li key={node.id} id={resultId(index)} role="option" aria-selected={selected}
              onPointerMove={event => {
                cancelHover();
                if (!selected && event.pointerType === "mouse") {
                  hoverTimer.current = setTimeout(() => onSelect(node.id), 180);
                }
              }}
              onPointerLeave={cancelHover}
              ref={selected ? selectedResult : undefined} onClick={() => onOpen(node)}
              onMouseDown={preventMiddleAutoScroll}
              onAuxClick={event => { if (event.button === 1) onOpen(node, true); }}>
              {node.url === undefined ? <FolderIcon appearance={data.styles.get(node.id)} /> : <BookmarkFavicon url={node.url} revision={faviconRevision} />}
              <span><strong>{bookmarkTitle(node)}</strong><small>{folders.join(" › ") || t("Bookmark root")}</small></span>
            </li>;
          })}
        </ul>
        {selectedIndex >= 0 && <button type="button" className="bm-locate ui-button ui-button-secondary"
          aria-describedby={resultId(selectedIndex)} onClick={onLocate}>
          <Icon name="crosshair" size={16} /> {t("Locate on map")}
        </button>}
        {query?.trim() && !results.length && <p role="status">{t("No matching bookmarks.")}</p>}
      </div>}
    </div>
  );
}
