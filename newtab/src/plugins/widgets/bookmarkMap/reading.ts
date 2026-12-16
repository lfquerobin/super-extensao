export type Step = "line" | "paragraph";

export function textCounts(article: HTMLElement) {
  const text = (article.innerText ?? article.textContent ?? "").replace(/\s+/gu, " ").trim();
  // Segment languages without spaces too, e.g. Japanese book titles.
  let words = 0, characters = 0;
  const { Segmenter } = Intl as typeof Intl & {
    Segmenter?: new (locale: undefined, options: { granularity: "word" }) => {
      segment(text: string): Iterable<{ isWordLike: boolean }>;
    };
  };
  if (Segmenter) {
    for (const segment of new Segmenter(undefined, { granularity: "word" }).segment(text))
      if (segment.isWordLike) words++;
  } else words = text.match(/[\p{L}\p{N}]+(?:['’‐-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  for (const _ of text) characters++;
  return { words, characters };
}

export function nextStop(points: number[], from: number, direction: number, end: number) {
  let low = 0, high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid] <= from + (direction > 0 ? 1 : -1)) low = mid + 1;
    else high = mid;
  }
  return direction > 0 ? points[low] ?? end : points[low - 1] ?? 0;
}

// Scroll to the first fully opaque pixel, including when restoring a chapter.
export function readingTop(view: HTMLElement) {
  const padding = parseFloat(view.ownerDocument.defaultView!.getComputedStyle(view).paddingTop) || 0;
  return view.getBoundingClientRect().top + view.clientTop + padding;
}

// Work in CSS pixels. Preserve queued notches even while an earlier step is animating.
export function wheelReading(view: HTMLElement, article: HTMLElement, step: Step) {
  let frame = 0, target = 0, residual = 0, last = 0;
  let stops: number[] | undefined;
  function cancel() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    residual = 0;
  }
  function invalidate() {
    stops = undefined;
  }
  function measure() {
    const points = [0];
    const origin = readingTop(view) - view.scrollTop;
    const doc = article.ownerDocument;
    const range = doc.createRange();
    const walker = doc.createTreeWalker(article, 5); // SHOW_ELEMENT | SHOW_TEXT
    const seen = new Set<Element>();
    let lastCenter = -Infinity;
    function record(rect: DOMRect) {
      // Bold, links, footnotes and italics may yield several boxes on one line.
      const center = rect.top + rect.height / 2;
      if (rect.top > lastCenter && lastCenter !== -Infinity) {
        const offset = rect.top - origin;
        if (offset > points[points.length - 1] + 1) points.push(offset);
      }
      lastCenter = Math.max(lastCenter, center);
    }
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeType === 3;
      if (text ? !node.textContent?.trim() : !["IMG", "HR"].includes(node.nodeName)) continue;
      const block = node.parentElement?.closest("p,h1,h2,h3,h4,h5,h6,li,pre,tr,dt,dd") ?? node.parentElement!;
      if (step === "paragraph" && seen.has(block) && block !== article) continue;
      if (step === "paragraph" && text && block.hasAttribute("data-tab-lines")) {
        const content = node.textContent!;
        for (const match of content.matchAll(/[^\n]+/g)) {
          if (!match[0].trim()) continue;
          range.setStart(node, match.index!);
          range.setEnd(node, match.index! + match[0].length);
          const rect = range.getClientRects()[0];
          if (rect) record(rect);
        }
        seen.add(block);
        continue;
      }
      if (text) range.selectNodeContents(node);
      const rects = text ? range.getClientRects() : (node as Element).getClientRects();
      for (let i = 0; i < rects.length; i++) {
        const rect = rects[i];
        if (!rect.width || !rect.height) continue;
        record(rect);
        if (step === "paragraph") { seen.add(block); break; }
      }
    }
    return points;
  }
  function wheel(event: WheelEvent) {
    if (!event.deltaY || event.ctrlKey || event.metaKey || event.shiftKey ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.defaultPrevented) return;
    const end = view.scrollHeight - view.clientHeight;
    if (end <= 0) return;
    event.preventDefault();
    const direction = Math.sign(event.deltaY);
    // High-resolution touchpads can send many sub-line events for one gesture.
    if (event.timeStamp - last > 180 || residual * direction < 0) residual = 0;
    last = event.timeStamp;
    if (event.deltaMode === 0 && Math.abs(event.deltaY) < 24) {
      residual += event.deltaY;
      if (Math.abs(residual) < 24) return;
    }
    move(direction, end);
  }
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.isContentEditable || target?.closest?.("input,textarea,select,.gh-options,[role=slider],[role=combobox]")) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      if (["Home", "End", "PageDown", "PageUp", " "].includes(event.key)) cancel();
      return;
    }
    const end = view.scrollHeight - view.clientHeight;
    if (end <= 0) return;
    event.preventDefault();
    move(event.key === "ArrowDown" ? 1 : -1, end);
  }
  function move(direction: number, end: number) {
    residual = 0;
    const start = view.scrollTop;
    const from = frame ? target : start;
    const next = nextStop(stops ??= measure(), from, direction, end);
    const to = Math.min(end, Math.max(0, next));
    if (to === from) return;
    cancel();
    target = to;
    if (view.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      view.scrollTop = to;
      return;
    }
    const duration = step === "paragraph" ? 265 : 155;
    let began: number | undefined;
    const tick = (time: number) => {
      began ??= time;
      const fraction = Math.min(1, (time - began) / duration);
      view.scrollTop = start + (to - start) * (1 - (1 - fraction) ** 3);
      frame = fraction < 1 ? requestAnimationFrame(tick) : 0;
    };
    frame = requestAnimationFrame(tick);
  }
  view.addEventListener("wheel", wheel, { passive: false });
  view.addEventListener("pointerdown", cancel);
  const keyboard = view.closest<HTMLElement>("dialog") ?? view;
  keyboard.addEventListener("keydown", keydown);
  view.addEventListener("touchstart", cancel, { passive: true });
  const resize = new ResizeObserver(invalidate);
  resize.observe(article);
  resize.observe(view);
  article.ownerDocument.fonts?.addEventListener("loadingdone", invalidate);
  article.addEventListener("load", invalidate, true);
  return () => {
    cancel();
    resize.disconnect();
    article.ownerDocument.fonts?.removeEventListener("loadingdone", invalidate);
    article.removeEventListener("load", invalidate, true);
    view.removeEventListener("pointerdown", cancel);
    keyboard.removeEventListener("keydown", keydown);
    view.removeEventListener("touchstart", cancel);
    view.removeEventListener("wheel", wheel);
  };
}

export function readingPace() {
  let top = 0, range = -1, since = 0, last = 0, active = false;
  let distance = 0, seconds = 0;
  return (position: number, extent: number, viewport: number, time: number, visible = true) => {
    const end = Math.max(0, extent);
    const here = Math.min(end, Math.max(0, position));
    const delta = here - top;
    const changed = range !== end;
    if (changed || !visible || Math.abs(delta) > viewport || time - last > 30000) {
      active = false;
      if (changed) distance = seconds = 0;
    }
    if (visible && !changed && Math.abs(delta) <= viewport && delta) {
      if (!active) { active = true; since = time; }
      else {
        const elapsed = (time - since) / 1000;
        // Decay older samples over about two minutes of active reading.
        const weight = Math.exp(-elapsed / 120);
        seconds = seconds * weight + elapsed;
        distance = Math.max(0, distance * weight + delta);
        since = time;
      }
      last = time;
    }
    top = here;
    range = end;
    const done = end - here <= 1;
    const remaining = !done && seconds >= 5 && distance >= 60
      ? Math.ceil((end - here) * seconds / distance / 60) : undefined;
    return { percent: done ? 100 : Math.min(99, Math.floor(100 * here / end)), remaining };
  };
}
