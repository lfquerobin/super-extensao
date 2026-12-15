import { API } from "../../types";

import { IpData } from "./types";
import { t } from "../../../locales/ui";

function validAddress(ip: unknown): ip is string {
  if (typeof ip !== "string") return false;
  if (!ip.includes(":")) {
    const parts = ip.split(".");
    return parts.length === 4 && parts.every(part =>
      /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
  }
  // Use the browser's IPv6 parser, including compressed and IPv4-mapped forms.
  if (!/^[a-fA-F0-9:.]+$/.test(ip)) return false;
  try {
    return new URL(`https://[${ip}]/`).hostname.startsWith("[");
  } catch {
    return false;
  }
}

export async function getIpInfo(loader: API["loader"]): Promise<IpData> {
  loader.push();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch("https://ipwho.is/", {
      credentials: "omit", redirect: "error", cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data?.success !== true || !validAddress(data.ip)) throw new Error();
    return {
      ip: data.ip,
      city: typeof data.city === "string" ? data.city : "",
      country: typeof data.country === "string" ? data.country : "",
      timestamp: Date.now(),
    };
  } catch {
    throw new Error(t("Unable to update IP information. Check your connection and try again later."));
  } finally {
    clearTimeout(timer);
    loader.pop();
  }
}
