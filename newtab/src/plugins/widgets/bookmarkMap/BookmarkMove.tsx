import React, { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../../../locales/ui";
import { UiActions, UiAsyncState, UiButton, UiDialog, UiField, UiInput, UiTitle } from "../../../ui";
import { Icon } from "../../../views/shared";
import { Bookmark, BookmarkDrop, BookmarkSnapshot, canDropBookmark, childrenOf, folderOrder, moveBookmark, pathTo } from "./browserBookmarks";
import { bookmarkTitle, FolderIcon } from "./bookmarkPresentation";
import { normalizeSearch, resultWindow } from "./BookmarkSearchPanel";
import "./BookmarkMove.css";

function destinations(data: BookmarkSnapshot, itemId: string) {
  const current = data.nodes.get(itemId)?.parentId;
  const folders = [];
  for (const node of data.nodes.values()) {
    if (node.url !== undefined || node.id === current || !canDropBookmark(data, itemId, { parentId: node.id })) continue;
    const name = node.id === data.root.id ? t("Bookmark root") : bookmarkTitle(node);
    const parent = pathTo(data, node.id).slice(1, -1).map(id => bookmarkTitle(data.nodes.get(id)!)).join(" › ");
    folders.push({ node, name, parent, search: normalizeSearch(name + " " + parent) });
  }
  return folders;
}

const rowHeight = 54;
export function BookmarkMove({ data, item, cancel, moved }: {
  data: BookmarkSnapshot; item: Bookmark; cancel(): void; moved(parentId: string): void;
}) {
  const title = useId(), listId = useId(), description = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const selectedRow = useRef<HTMLLIElement>(null);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const [position, setPosition] = useState("");
  const [scrollRow, setScrollRow] = useState(0);
  const folders = useMemo(() => destinations(data, item.id), [data, item.id]);
  const results = useMemo(() => {
    const terms = normalizeSearch(query.trim()).split(/\s+/);
    return folders.filter(entry => terms.every(term => entry.search.includes(term)));
  }, [folders, query]);
  // A disappeared selection must never silently switch to a different folder.
  const index = selectedId === undefined && results.length ? 0 : results.findIndex(entry => entry.node.id === selectedId);
  const selected = results[index];
  const manual = selected && folderOrder(data, selected.node.id).mode === "manual";
  const siblings = selected && manual ? childrenOf(data, selected.node.id) : [];
  const last = siblings.length + 1;
  const slot = position === "" ? last : Number(position);
  const invalid = !!manual && (!Number.isInteger(slot) || slot < 1 || slot > last);
  const { windowed, indices } = resultWindow(results.length, index, scrollRow);
  const optionId = (i: number) => listId + "-" + i;
  useLayoutEffect(() => {
    if (selected && selectedId === undefined) setSelectedId(selected.node.id);
    selectedRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [index, query, selected, selectedId]);
  const dismiss = () => { if (!inFlight.current) cancel(); };
  const confirm = async () => {
    if (!selected || invalid || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFailed(false);
    try {
      // Pass the sibling identity so a concurrent deletion cannot redirect the move.
      const before = manual && slot < last ? siblings[slot - 1] : undefined;
      await moveBookmark(item.id, { parentId: selected.node.id, referenceId: before?.id, side: "before" }, item.parentId);
    } catch {
      inFlight.current = false;
      setSaving(false);
      setFailed(true);
      return;
    }
    moved(selected.node.id);
  };
  const select = (i: number) => {
    if (inFlight.current || !results[i]) return;
    setSelectedId(results[i].node.id);
    setPosition("");
    setFailed(false);
    input.current?.focus({ preventScroll: true });
  };
  const keyboard = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const key = event.key;
    if (key === "Enter") {
      event.preventDefault();
      if (!event.repeat) void confirm();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const next = index < 0 ? 0 : index + (key === "ArrowDown" ? 1 : -1);
      select(Math.min(results.length - 1, Math.max(0, next)));
    }
  };
  const label = t("Search folders");
  return <UiDialog className="bm-editor bm-move ui-confirmation" onDismiss={dismiss}
    initialFocus={() => input.current} aria-labelledby={title} aria-describedby={description}>
    <header>
      <UiTitle id={title}>{t("Move to…")}</UiTitle>
      <UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close")} onClick={dismiss} disabled={saving}>
        <Icon name="x" size={17} />
      </UiButton>
    </header>
    <span className="bm-move-item" id={description} title={bookmarkTitle(item)}>{bookmarkTitle(item)}</span>
    <UiInput ref={input} role="combobox" aria-label={label} placeholder={label} autoComplete="off"
      aria-controls={listId} aria-autocomplete="list" aria-expanded={!!results.length}
      aria-activedescendant={selected ? optionId(index) : undefined}
      readOnly={saving} value={query} onKeyDown={keyboard}
      onChange={event => {
        setQuery(event.currentTarget.value);
        setSelectedId(undefined);
        setPosition("");
        setFailed(false);
        setScrollRow(0);
        if (list.current) list.current.scrollTop = 0;
      }} />
    <ul id={listId} role="listbox" ref={list} aria-label={t("Destination folder")} hidden={!results.length}
      onScroll={event => setScrollRow(Math.floor(event.currentTarget.scrollTop / rowHeight))}
      style={{ "--bm-move-height": results.length * rowHeight + "px" } as React.CSSProperties}>
      {indices.map(i => {
        const { node, name, parent } = results[i];
        const selected = i === index;
        return <li key={node.id} id={optionId(i)} role="option" aria-selected={selected}
          aria-posinset={i + 1} aria-setsize={results.length} title={parent ? parent + " › " + name : name}
          style={{ height: rowHeight, top: windowed ? i * rowHeight : undefined, position: windowed ? "absolute" : undefined }}
          ref={selected ? selectedRow : undefined} onMouseDown={event => event.preventDefault()} onClick={() => select(i)}>
          <FolderIcon appearance={data.styles.get(node.id)} />
          <span><strong>{name}</strong>{parent && <small>{parent}</small>}</span>
          {selected && <Icon name="check" size={16} />}
        </li>;
      })}
    </ul>
    {!results.length && <span role="status">{folders.length ? t("No matching folders.") : t("No other folders available.")}</span>}
    {manual && last > 1 && <UiField className="bm-move-position">
      <span>{t("Position in folder")} (1–{last})</span>
      <UiInput type="number" min={1} max={last} step={1} placeholder={String(last)}
        value={position} onChange={event => setPosition(event.currentTarget.value)}
        readOnly={saving} aria-invalid={invalid} />
    </UiField>}
    {selected && !manual && <small>{t("Alphabetical order applies here.")}</small>}
    {saving && <UiAsyncState kind="loading" text={t("Moving…")} />}
    {failed && <UiAsyncState kind="error" text={t("Could not move this item. Check the destination and try again.")} />}
    <UiActions className="ui-actions-end">
      <UiButton className="ui-button-secondary" disabled={saving} onClick={dismiss}>{t("Cancel")}</UiButton>
      <UiButton className="ui-button-primary" disabled={!selected || invalid || saving} onClick={() => void confirm()}>
        {failed ? t("Try again") : t("Move")}
      </UiButton>
    </UiActions>
  </UiDialog>;
}

export function dropHint(data: BookmarkSnapshot, target?: BookmarkDrop) {
  const folder = target && data.nodes.get(target.parentId);
  if (!target || !folder) return t("Drop on a folder or between items. Esc cancels.");
  const name = folder.id === data.root.id ? t("Bookmark root") : bookmarkTitle(folder);
  if (folderOrder(data, target.parentId).mode !== "manual") return name + " · " + t("Alphabetical order applies here.");
  const reference = target.referenceId && data.nodes.get(target.referenceId);
  if (!reference) return t("Move to…") + " " + name;
  return name + " · " + (target.side === "after" ? t("After {item}") : t("Before {item}")).replace("{item}", () => bookmarkTitle(reference));
}
