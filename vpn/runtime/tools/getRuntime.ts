import { getGlobalBrowser } from "./getGlobalBrowser";

export function getRuntime() { return getGlobalBrowser().runtime; }
