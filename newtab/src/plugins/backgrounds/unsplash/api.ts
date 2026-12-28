/* SPDX-License-Identifier: GPL-3.0-only */
import type { Data, Image } from "./types";
import { httpsUrl, json, readProviderKey, request, ProviderError } from "../shared/provider";

type Filters = Omit<Data, "timeout" | "paused">;

const batchSize = 10;

function criteria(filter: Filters) {
  const url = new URL("https://api.unsplash.com/photos/random");
  const fields = url.searchParams;
  fields.set("count", String(batchSize));
  if (filter.by === "topics" || filter.by === "search") {
    fields.set("orientation", "landscape");
    if (filter.by === "topics") fields.set("topics", filter.topics);
    else {
      if (filter.search) fields.set("query", filter.search);
      if (filter.featured) fields.set("featured", "true");
    }
  } else fields.set("collections", filter.by === "collections" ? filter.collections : "1053828");
  return url.href;
}

interface Source {
  urls?: { raw?: string };
  links?: { html?: string };
  user?: { name?: string; links?: { html?: string } };
  location?: { title?: string; name?: string };
}

function photo(source: Source): Image {
  const person = source?.user;
  if (!person || typeof person.name !== "string") throw new ProviderError("response");
  const place = source.location;
  return {
    src: httpsUrl(source.urls?.raw),
    credit: {
      userName: person.name,
      userLink: httpsUrl(person.links?.html),
      imageLink: httpsUrl(source.links?.html),
      location: [place?.name, place?.title].find(value => typeof value === "string"),
    },
  };
}

export async function fetchImages(filter: Filters, credential?: string): Promise<Image[]> {
  const key = credential ?? await readProviderKey("unsplash");
  const headers = new Headers();
  headers.set("Authorization", "Client-ID " + key);
  const result = await request(criteria(filter), json, {
    headers, cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  });
  if (!Array.isArray(result)) throw new ProviderError("response");
  if (!result.length) throw new ProviderError("empty");
  return result.slice(0, batchSize).map(photo);
}

export function calculateWidth(screenWidth = 1920, pixelRatio = 1) {
  // Cache the same resource for neighboring screen sizes.
  const steps = Math.ceil(screenWidth * pixelRatio / 240);
  return 240 * Math.min(16, Math.max(8, steps));
}

export function buildLink(raw: string) {
  const resource = new URL(httpsUrl(raw));
  const size = calculateWidth(window.innerWidth, window.devicePixelRatio);
  resource.searchParams.set("w", size.toString());
  resource.searchParams.set("q", "85");
  return resource.href;
}
