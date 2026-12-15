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

// Work in CSS pixels. Preserve queued notches even while an earlier step is animating.
export function wheelReading(view: HTMLElement, article: HTMLElement, step: Step, line: number) {
  let frame = 0, target = 0, residual = 0, last = 0;
  let stops: number[] | undefined;
  function cancel() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    residual = 0;
  }
  function invalidate() { stops = undefined; }
  function paragraphs() {
    const points: number[] = [0];
    const blocks = article.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,pre,table,hr,dt,dd");
    const origin = blocks[0]?.getBoundingClientRect().top ?? 0;
    blocks.forEach(block => {
      const offset = block.getBoundingClientRect().top - origin;
      if (offset > points[points.length - 1] + 1) points.push(offset);
    });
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
    residual = 0;
    const start = view.scrollTop;
    const from = frame ? target : start;
    const next = step === "paragraph"
      ? nextStop(stops ??= paragraphs(), from, direction, end)
      : from + direction * line;
    const to = Math.min(end, Math.max(0, next));
    if (to === from) return;
    cancel();
    target = to;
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
  view.addEventListener("keydown", cancel);
  view.addEventListener("touchstart", cancel, { passive: true });
  const resize = new ResizeObserver(() => { stops = undefined; });
  resize.observe(article);
  article.addEventListener("load", invalidate, true);
  return () => {
    cancel();
    resize.disconnect();
    article.removeEventListener("load", invalidate, true);
    view.removeEventListener("pointerdown", cancel);
    view.removeEventListener("keydown", cancel);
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
