/* SPDX-License-Identifier: GPL-3.0-only */
import tlds from "tlds";
export const destinations = [
  ["google", "Google", "www.google.com/search?q="],
  ["bing", "Bing", "www.bing.com/search?q="],
  ["baidu", "Baidu 百度", "www.baidu.com/s?wd="],
  ["duckduckgo", "DuckDuckGo", "duckduckgo.com/?q="],
  ["qwant", "Qwant", "www.qwant.com/?q="],
  ["ecosia", "Ecosia", "www.ecosia.org/search?q="],
  ["lilo", "Lilo", "search.lilo.org/results.php?q="],
  ["startpage", "Startpage", "www.startpage.com/do/search?q="],
  ["yandex", "Яндекс", "yandex.ru/search/?text="],
  ["mail.ru", "Поиск Mail.Ru", "go.mail.ru/search?q="],
  ["metager", "MetaGer", "metager.de/meta/meta.ger3?eingabe="],
  ["brave", "Brave", "search.brave.com/search?q="],
] as const;
const suffixes = new Set(tlds);
export function navigate(input: string, provider: string) {
  const query = input.trim();
  if (!/\s/.test(query)) {
    const explicit = /^https?:\/\//i.test(query);
    try {
      const address = new URL(explicit ? query : "https://" + query);
      const domain = address.hostname.split(".");
      const known = domain.length > 1 && suffixes.has(domain.pop()!);
      if (!address.username && !address.password && (explicit || known)) return address.href;
    } catch { /* Fall through to a search. */ }
  }
  const [, , endpoint] = destinations.find(([key]) => provider === key) ?? destinations[0];
  return "https://" + endpoint + encodeURIComponent(query);
}
