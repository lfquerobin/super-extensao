export const probeUrl = "https://api.protonvpn.ch/tests/ping";
export const alternateProbeUrl = "https://protonvpn.com/";

/** A credential-free HTTPS probe while website requests remain blocked. Not an IP attestation. */
export async function verifyTunnel(
  fetcher: typeof fetch,
  current: () => boolean,
  timeoutMs = 10000,
  url: typeof probeUrl | typeof alternateProbeUrl = probeUrl,
): Promise<boolean> {
  if (!current()) return false;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, timeoutMs);
  });
  const request = (async () => {
    let response: Response;
    try {
      response = await fetcher(url, {
        method: "HEAD",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
      void response.body?.cancel().catch(() => {});
      if (!current() || response.redirected || (response.url && response.url !== url)) return false;
    } catch {
      return false;
    }
    if (response.status === 403 || response.status === 451) throw new Error("VpnProbeForbidden");
    if (response.status === 407) throw new Error("VpnProbeAuthRequired");
    return response.ok;
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer!);
    controller.abort();
  }
}
