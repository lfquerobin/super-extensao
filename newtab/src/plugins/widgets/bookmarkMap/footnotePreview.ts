// Keep previews outside the masked scroll area and the measured chapter text.
export function footnotePreviews(view: HTMLElement, article: HTMLElement, signal: AbortSignal) {
  const refs = article.querySelectorAll<HTMLAnchorElement>(".footnote-ref > a");
  if (!refs.length) return;
  const doc = article.ownerDocument;
  const preview = doc.createElement("div");
  preview.className = "gh-footnote-preview";
  preview.setAttribute("role", "tooltip");
  let active: HTMLAnchorElement | undefined;
  let timer: number | undefined;

  function close() {
    window.clearTimeout(timer);
    active?.removeAttribute("aria-describedby");
    active = undefined;
    preview.remove();
  }

  function show(link: HTMLAnchorElement) {
    window.clearTimeout(timer);
    if (active === link) return;
    close();
    const note = doc.getElementById(link.hash.slice(1));
    if (!note?.matches(".footnote-item") || !article.contains(note)) return;

    // Reuse formatted Markdown without copying navigation, IDs or image requests.
    const copy = note.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".footnote-backref").forEach(el => el.remove());
    copy.querySelectorAll("a").forEach(el => el.replaceWith(...Array.from(el.childNodes)));
    copy.querySelectorAll("img").forEach(img => img.replaceWith(img.alt));
    copy.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
    preview.replaceChildren(...Array.from(copy.childNodes));
    preview.id = link.id + "-preview";
    preview.style.fontSize = "clamp(15px, " + parseFloat(getComputedStyle(article).fontSize) * .9 + "px, 24px)";
    view.after(preview);
    preview.scrollTop = 0;

    const bounds = view.getBoundingClientRect();
    const ref = link.getBoundingClientRect();
    const above = ref.top - bounds.top, below = bounds.bottom - ref.bottom;
    const center = ref.left - bounds.left + ref.width / 2;
    const width = preview.offsetWidth;
    preview.style.left = Math.max(8, Math.min(center - width / 2, bounds.width - width - 8)) + "px";
    preview.style.maxHeight = Math.max(0, Math.max(above, below) - 16) + "px";
    preview.style.top = (above > below ? above - preview.offsetHeight - 8 : ref.bottom - bounds.top + 8) + "px";
    active = link;
    link.setAttribute("aria-describedby", preview.id);
  }

  function leave() {
    window.clearTimeout(timer);
    // Allow the pointer to cross the gap between the number and the note.
    timer = window.setTimeout(close, 180);
  }
  refs.forEach(link => {
    link.addEventListener("mouseenter", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => show(link), 130);
    }, {signal});
    link.addEventListener("mouseleave", leave, {signal});
    link.addEventListener("focus", () => {
      // Tabbing to an off-screen reference scrolls the reader before the next frame.
      if (link.matches(":focus-visible")) requestAnimationFrame(() => {
        if (!signal.aborted && doc.activeElement === link) show(link);
      });
    }, {signal});
    link.addEventListener("blur", close, {signal});
    link.addEventListener("click", close, {signal});
  });
  preview.addEventListener("mouseenter", () => window.clearTimeout(timer), {signal});
  preview.addEventListener("mouseleave", leave, {signal});
  view.addEventListener("scroll", close, {signal});
  window.addEventListener("resize", close, {signal});
  window.addEventListener("blur", close, {signal});
  doc.addEventListener("keydown", event => {
    if (!active || event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, {capture: true, signal});
  signal.addEventListener("abort", close, {once: true});
}
