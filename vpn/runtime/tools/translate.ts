import { getLocale } from "./locale";

export const english = {
  "signedIn": "VPN session started",
  "continue": "Open Super Extensão to continue",
  "signedOut": "VPN session ended",
  "active": "VPN active",
  "connecting": "Connecting",
  "connected": "Connected via {0}",
  "disconnected": "VPN disconnected",
  "offline": "No network connection",
  "noServer": "No VPN server available",
  "cancelled": "Request interrupted",
  "unavailable": "VPN service unavailable",
  "blocked": "Another program blocked the VPN",
  "managed": "Your device manages this setting",
  "permissions": "Check network permissions",
  "failure": "VPN operation failed"
};
type Message = keyof typeof english;
let current: Partial<typeof english> = {};
let generation = 0;

export function vpnText(key: Message, value = ""): string {
  return (current[key] || english[key]).replace("{0}", () => value);
}

export async function fetchTranslations(): Promise<void> {
  const revision = ++generation;
  const locale = getLocale();
  current = {};
  if (locale === "en_US") return;
  try {
    const response = await fetch("/vpn/locales/" + locale + ".json");
    if (!response.ok) return;
    const data = await response.json();
    if (generation !== revision) return;
    for (const key of Object.keys(english) as Message[]) {
      if (typeof data?.[key] === "string") current[key] = data[key];
    }
  } catch {
    // Offline or incomplete installation. Keep the built-in messages.
  }
}
