/* SPDX-License-Identifier: GPL-3.0-only */
import type { Loader } from "../../types";
import type { Data, Gif } from "./types";
import { httpsUrl, json, readProviderKey, request, ProviderError } from "../shared/provider";

async function imageBytes(response: Response) {
  const file = await response.blob();
  if (file.size && /^image\//i.test(file.type)) return file;
  throw new ProviderError("image");
}

export async function getGif(prefs: Pick<Data, "tag" | "nsfw">, loader: Loader, credential?: string): Promise<Gif> {
  const query = new URL("https://api.giphy.com/v1/gifs/random");
  query.searchParams.set("api_key", credential ?? await readProviderKey("giphy"));
  query.searchParams.set("rating", prefs.nsfw ? "r" : "g");
  const choices = prefs.tag.split(",").map(word => word.trim()).filter(Boolean);
  if (choices.length) query.searchParams.set("tag", choices[Math.trunc(choices.length * Math.random())]);
  loader.push();
  try {
    const payload = await request(new Request(query.href), json, {
      redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    });
    const code = payload?.meta?.status;
    if (code && code !== 200) throw new ProviderError("http", code);
    const result = payload?.data;
    if (!result || Array.isArray(result)) throw new ProviderError("empty");
    const link = httpsUrl(result.url);
    const media = result.images?.original;
    const src = httpsUrl(media?.webp || media?.url);
    // A CDN denial is independent of the API key used to fetch metadata.
    const data = await request(src, imageBytes).catch(() => {throw new ProviderError("image");});
    return { link, data };
  } finally { loader.pop(); }
}
