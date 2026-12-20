export declare const probeUrl = "https://api.protonvpn.ch/tests/ping";
export declare const alternateProbeUrl = "https://protonvpn.com/";
/** A credential-free HTTPS probe while website requests remain blocked. Not an IP attestation. */
export declare function verifyTunnel(fetcher: typeof fetch, current: () => boolean, timeoutMs?: number, url?: typeof probeUrl | typeof alternateProbeUrl): Promise<boolean>;
