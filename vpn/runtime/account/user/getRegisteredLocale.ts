import { getPmUserFromBackground } from "./getPmUserFromBackground";

export async function getRegisteredLocale() {
  const user = await getPmUserFromBackground(200).catch(() => undefined);
  const preference = user?.Locale;
  return preference?.HasRegisteredLocale && preference.Locale || undefined;
}
