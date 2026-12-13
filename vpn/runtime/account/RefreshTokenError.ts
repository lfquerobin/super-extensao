export class RefreshTokenError extends Error {
  readonly logout = true;
  constructor(reason = "VpnSessionUnavailable") {
    super(reason);
    this.name = "RefreshTokenError";
  }
}
