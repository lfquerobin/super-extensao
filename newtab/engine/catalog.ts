/* SPDX-License-Identifier: GPL-3.0-only
 * Plugin identities retained from Tabliss 2.6.0. */
export interface PluginDefinition {
  key: string;
  name: string;
  description: string;
  supportsBackdrop?: boolean;
  webOnly?: boolean;
}
export type PluginEntry<B> = B & PluginDefinition;
export interface Catalog<B> {
  get(key: string): PluginEntry<B>;
  find(key: string): PluginEntry<B> | undefined;
  list(kind: "widget" | "background"): PluginEntry<B>[];
}

export const pluginDefinitions: readonly PluginDefinition[] = [
  {
    key: "background/colour",
    name: "Solid Colour",
    description: "Choose one background color.",
  },
  {
    key: "background/giphy",
    name: "GIPHY",
    description: "Show animated GIFs that match your tags.",
    supportsBackdrop: true,
  },
  {
    key: "background/gradient",
    name: "Colour Gradient",
    description: "Blend two colors at the angle you choose.",
  },
  {
    key: "background/image",
    name: "Upload Images",
    description: "Rotate through pictures on this device.",
    supportsBackdrop: true,
  },
  {
    key: "background/unsplash",
    name: "Unsplash",
    description: "Find photos by topic, collection or search.",
    supportsBackdrop: true,
  },
  {
    key: "widget/bookmark-map",
    name: "Bookmark map",
    description: "Explore and edit your browser bookmarks in a visual tree.",
  },
  {
    key: "widget/css",
    name: "Custom CSS",
    description: "Customize dashboard styles with your own CSS.",
  },
  {
    key: "widget/github",
    name: "GitHub Calendar",
    description: "View a GitHub profile’s contribution calendar.",
  },
  {
    key: "widget/greeting",
    name: "Greeting",
    description: "Display a greeting based on the time of day.",
  },
  {
    key: "widget/ipInfo",
    name: "IP Info",
    description: "Check your public IP address, city and country.",
  },
  {
    key: "widget/js",
    name: "Custom JS",
    description: "Run JavaScript on the web dashboard.",
    webOnly: true,
  },
  {
    key: "widget/links",
    name: "Quick Links",
    description: "Open saved addresses with a click or a shortcut.",
  },
  {
    key: "widget/literature-clock",
    name: "Literature Clock",
    description: "Read a passage that mentions the current time.",
  },
  {
    key: "widget/message",
    name: "Message",
    description: "Keep a personal message on your dashboard.",
  },
  {
    key: "widget/nba",
    name: "NBA Scores",
    description: "Follow the schedule and scores for NBA games.",
  },
  {
    key: "widget/notes",
    name: "Notes",
    description: "Write and edit notes directly on the dashboard.",
  },
  {
    key: "widget/quote",
    name: "Quotes",
    description: "Choose a daily quote or an offline programming joke every hour.",
  },
  {
    key: "widget/search",
    name: "Search Box",
    description: "Search the web or open a website by address.",
  },
  {
    key: "widget/time",
    name: "Time",
    description: "Add a clock with an optional date and time zone.",
  },
  {
    key: "widget/todo",
    name: "Todos",
    description: "Organize tasks and mark them complete.",
  },
  {
    key: "widget/weather",
    name: "Weather",
    description: "Check local conditions and the forecast.",
  },
  {
    key: "widget/workHours",
    name: "Work Hours",
    description: "See how much of your shift has passed.",
  },
];

/** Metadata/availability belong to the host; bindings supply implementations only. */
export function createCatalog<B>(
  bindings: ReadonlyMap<string, B>,
  translate: (text: string) => string,
  target = "chromium"
): Catalog<B> {
  const entries = new Map<string, PluginEntry<B>>();
  for (const definition of pluginDefinitions) {
    if (definition.webOnly && target !== "web") continue;
    if (!bindings.has(definition.key))
      throw Error(`Missing plugin binding: ${definition.key}`);
    const entry = {
      ...bindings.get(definition.key),
      ...definition,
    } as PluginEntry<B>;
    // Keep labels live when the shared language changes.
    Object.defineProperties(entry, {
      name: { get: () => translate(definition.name), enumerable: true },
      description: {
        get: () => translate(definition.description),
        enumerable: true,
      },
    });
    entries.set(definition.key, Object.freeze(entry));
  }
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) throw Error(`Unable to find config for plugin: ${key}`);
      return entry;
    },
    find: (key) => entries.get(key),
    list: (kind) =>
      [...entries.values()]
        .filter((entry) => entry.key.startsWith(kind + "/"))
        .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
