import { getGlobalBrowser } from "./getGlobalBrowser";

export function getTabs() {
  const {tabs} = getGlobalBrowser();
  if (!tabs) throw new Error("VpnTabsUnavailable");
  return tabs;
}
