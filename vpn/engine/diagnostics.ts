export type ConnectionStage =
  | "proxy-read"
  | "network-block"
  | "credentials"
  | "credentials-validation"
  | "proxy-apply"
  | "tunnel-verification"
  | "connected";
export type DiagnosticOutcome = "started" | "succeeded" | "failed";
const reasons = new Set([
  "VpnProbeForbidden", "VpnProbeAuthRequired", "VpnProbeCertificate",
  "VpnProbeOffline", "VpnProbeProxyFailed", "VpnProbeDnsFailed",
  "VpnConnectionTimedOut", "VpnTunnelVerificationFailed", "VpnProxyNotApplied",
  "VpnProxyControlledElsewhere", "VpnProxyApiError", "VpnProxyUnavailable",
  "VpnInvalidProxyEndpoint", "VpnProxyClearFailed", "VpnTrafficGuardFailed",
  "VpnTrafficGuardUnavailable", "VpnTrafficGuardProbeBypassed",
  "VpnNetworkPredictionFailed", "VpnWebRTCSettingsFailed",
  "VpnWebRTCProtectionUnavailable", "VpnCredentialCancelled",
  "VpnCredentialRequestTimedOut", "VpnInvalidCredentials", "VpnExpiredCredentials",
  "VpnStorageReadTimedOut", "VpnStorageWriteTimedOut", "VpnStorageFailed",
]);

export function blockedReason(error: unknown): string {
  const message = (error as {message?: unknown} | undefined)?.message;
  return typeof message === "string" && reasons.has(message)
    ? message : "VpnTrafficBlocked";
}

// Fetch hides network details. Only correlate Chrome errors for the worker's
// own HEAD request during verification. Never retain URLs from browsing.
type Probe = { target: string; failure?: string; ambiguous?: boolean };
const active = new Set<Probe>();
export function observeProbeError(
  event: {method: string; initiator?: string; url: string; error: string},
  extensionOrigin: string,
) {
  if (active.size !== 1 || event.method !== "HEAD" || event.initiator !== extensionOrigin) return;
  const [probe] = active;
  if (!probe || probe.ambiguous || event.url !== probe.target) return;
  switch (event.error) {
    case "net::ERR_CERT_AUTHORITY_INVALID":
    case "net::ERR_CERT_COMMON_NAME_INVALID":
    case "net::ERR_PROXY_CERTIFICATE_INVALID":
    case "net::ERR_CERT_KNOWN_INTERCEPTION_BLOCKED":
      probe.failure = "VpnProbeCertificate"; break;
    case "net::ERR_INTERNET_DISCONNECTED":
      probe.failure = "VpnProbeOffline"; break;
    case "net::ERR_NAME_NOT_RESOLVED":
      probe.failure = "VpnProbeDnsFailed"; break;
    case "net::ERR_PROXY_CONNECTION_FAILED":
    case "net::ERR_TUNNEL_CONNECTION_FAILED":
      probe.failure = "VpnProbeProxyFailed"; break;
    case "net::ERR_NETWORK_ACCESS_DENIED":
    case "net::ERR_BLOCKED_BY_ADMINISTRATOR":
      probe.failure = "VpnProbeForbidden"; break;
  }
}

export async function checkTunnel(
  target: string, verify: () => Promise<boolean>, current: () => boolean,
) {
  const probe: Probe = {target};
  active.add(probe);
  if (active.size > 1) for (const attempt of active) attempt.ambiguous = true;
  try {
    if (!(await verify()) && current())
      throw new Error(!probe.ambiguous && probe.failure || "VpnTunnelVerificationFailed");
  } finally {
    active.delete(probe);
  }
}
interface Entry {
  time: number;
  stage: ConnectionStage;
  outcome: DiagnosticOutcome;
  reason?: string;
}

/** Local, bounded and deliberately independent of verbose service logs. */
export function createConnectionDiagnostics(
  warn: (entry: Entry) => void,
  now = Date.now,
) {
  const entries: Entry[] = [];
  return {
    record(stage: ConnectionStage, outcome: DiagnosticOutcome, error?: unknown) {
      const message = (error as { message?: unknown } | undefined)?.message;
      const reason = typeof message === "string" && reasons.has(message)
        ? message
        : "VpnConnectionFailed";
      const entry: Entry = {
        time: now(), stage, outcome,
        ...(outcome === "failed" ? { reason } : {}),
      };
      entries.push(entry);
      if (entries.length > 50) entries.shift();
      // Never pass the original error, state, credentials or request to console.
      if (outcome === "failed") warn({ ...entry });
    },
    read: () => entries.map(entry => ({ ...entry })),
  };
}
