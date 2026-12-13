import { getRuntime } from "./getRuntime";

const supported = "pt_BR pt_PT es_ES es_LA fr_FR de_DE it_IT nl_NL da_DK nb_NO sv_SE fi_FI ca_ES cs_CZ sk_SK sl_SI pl_PL hu_HU ro_RO ru_RU be_BY uk_UA el_GR tr_TR ka_GE ar_SA hi_IN fil_PH id_ID vi_VN th_TH ja_JP ko_KR zh_CN zh_TW".split(" ");
let preference = "";
getRuntime()?.onMessage.addListener((event: any) => {
  if (event?.channel === "super-vpn" && event.type === "locale")
    preference = typeof event.data?.locale === "string" ? event.data.locale : "";
});

function parse(value: string) {
  try {
    return new Intl.Locale(value.replace(/_/g, "-"));
  } catch {
    return undefined;
  }
}

export function getLocale(): string {
  const locale = parse(preference || globalThis.navigator?.language || "en");
  if (!locale) return "en_US";
  const {language, region, script} = locale;
  if (language === "es" && region && region !== "ES") return "es_LA";
  if (language === "zh" && (script === "Hant" || region === "HK" || region === "MO")) return "zh_TW";
  if (language === "no" || language === "nn") return "nb_NO";
  return supported.find(code => code === language + "_" + region)
    || supported.find(code => code.startsWith(language + "_")) || "en_US";
}

export function guessCountryFromLocale(): string | undefined {
  for (const candidate of [preference, globalThis.navigator?.language, ...(globalThis.navigator?.languages || [])]) {
    const region = candidate && parse(candidate)?.region;
    if (region && /^[A-Z]{2}$/.test(region)) return region;
  }
  return undefined;
}
