export function getGlobalBrowser(): typeof browser {
  return globalThis.browser ?? chrome as unknown as typeof browser;
}
