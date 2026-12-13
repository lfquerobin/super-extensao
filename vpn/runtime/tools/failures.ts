// No error objects, messages, URLs or account IDs enter the diagnostic stream.
let nextReport = 0;
export function handleError(error: unknown): void {
  const now = Date.now();
  if (!error || now < nextReport) return;
  nextReport = now + 300_000;
  console.warn("[Super VPN] VpnBackgroundOperationFailed");
}
