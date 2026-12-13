/* SPDX-License-Identifier: GPL-3.0-only */
// Older exports index preferences by plugin path. Stable slot IDs make retries repeatable.
type Fields = Record<string, any>;
function record(value: any): Fields {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  throw new TypeError("Unrecognized settings format.");
}
export function legacyLayout(source: Fields) {
  const { background, widgets } = record(source.dashboard);
  const storage = record(source.storage);
  const settings = record(source.settings ?? {});
  const match =
    typeof background === "string" &&
    /^(?:core|extra)\/backgrounds\/(colour|giphy|gradient|image|unsplash)$/.exec(background);
  if (!match || !Array.isArray(widgets)) throw new TypeError("Unrecognized settings format.");
  const font = storage["core/widgets/font"]?.settings;
  const result: Fields = {
    background: {
      key: "background/" + match[1],
      id: "legacy-background",
      display: { blur: 0, luminosity: 0 },
    },
    focus: false,
    timeZone: settings.timezone ?? null,
    "widget/default-time": null,
    "widget/default-greeting": null,
  };
  if (settings.locale) result.locale = settings.locale;
  if (storage[background]?.settings) result["data/legacy-background"] = record(storage[background].settings);
  widgets.forEach((path, index) => {
    if (path === "core/widgets/font" || path === "core/widgets/reload") return;
    const widget =
      typeof path === "string" &&
      /^(?:(?:core|extra)\/)?widgets\/(css|greeting|links|literature-clock|message|quote|search|time|todo|weather)$/.exec(
        path
      );
    if (!widget) throw new TypeError("Unrecognized settings format.");
    const id = "legacy-" + index;
    const display: Fields = { position: "middleCentre" };
    if (font) {
      display.colour = font.colour || "#ffffff";
      display.fontSize = font.size || 28;
      if (font.family) display.fontFamily = font.family;
    }
    result["widget/" + id] = { id, key: "widget/" + widget[1], order: index, display };
    const entry = storage[path];
    if (!entry) return;
    const data = record(entry.settings ?? {});
    const local = record(entry.local ?? {});
    if (widget[1] === "todo") Object.assign(data, local);
    if (widget[1] === "message" && typeof data.message === "string") data.messages = [data.message];
    if (widget[1] === "weather") data.showDetails = local.details === true;
    result["data/" + id] = data;
  });
  return result;
}
