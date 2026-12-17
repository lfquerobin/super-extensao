/** Only an authentication rejection should prompt a new Proton sign-in. */
export function requiresSignIn(reason: unknown): boolean {
  const error = reason as {message?: string; httpStatus?: number; Code?: number} | null;
  return error?.httpStatus === 401 || error?.Code === 10013 ||
    error?.message === "VpnSessionUnavailable" || error?.message === "VpnInvalidSessionResponse";
}

/** Public worker snapshot. No tokens, proxy credentials or internal endpoint. */
export function connectionView(
  current: {
    name?: string;
    data?: {server?: Record<string, unknown>; error?: unknown; blocked?: boolean};
  },
  confirmed: boolean,
  errorMessage?: string,
) {
  if (requiresSignIn(current.data?.error) && errorMessage !== "VpnTrafficBlocked")
    errorMessage = "VpnSessionUnavailable";
  const signedIn = current.name === 'on' || current.name === 'off';
  const state = !signedIn
    ? 'logged-out'
    : current.name !== 'on'
      ? 'disconnected'
      : confirmed
        ? 'connected'
        : current.data?.blocked && current.data?.error
          ? 'blocked'
          : 'connecting';
  const source =
    signedIn && current.name === 'on' ? current.data?.server : undefined;
  const server =
    source &&
    Object.fromEntries(
      [
        'id',
        'name',
        'entryCountry',
        'exitIp',
        'exitCountry',
        'exitCity',
        'exitEnglishCity',
        'secureCore',
      ].map((key) => [key, source[key]]),
    );
  return {
    signedIn,
    state: {
      state,
      server,
      ...(errorMessage ? {error: {message: errorMessage}} : {}),
    },
  };
}
