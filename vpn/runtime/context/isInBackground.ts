// Chromium MV3 service workers have no Document.
export function isInBackground() { return typeof document === "undefined"; }
