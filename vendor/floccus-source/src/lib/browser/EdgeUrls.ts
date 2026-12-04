// Edge rewrites chrome:// bookmarks when storing them. Use the cross-browser
// scheme when reading them back so the rewrite is not synced as a user edit.
export function isEdge(userAgent = globalThis.navigator?.userAgent || ''): boolean {
  return /\bEdgA?\//.test(userAgent)
}

export function edgeUrlToChrome(url: string): string {
  return typeof url === 'string' ? url.replace(/^edge:/i, 'chrome:') : url
}
