// Stable values shared with the installed interface and account relay.
export const StateChange = {
  CONNECT: "connect", CONNECTING: "connecting", DISCONNECT: "disconnect",
  SWITCH_ACCOUNT: "switchAccount", SIGN_OUT: "signOut",
} as const;
export const SettingChange = { BYPASS_LIST: "bypassList" } as const;
export const PermissionGrant = { PROXY: "proxy" } as const;
export const BackgroundAction = {
  BEGIN_LOGIN: "beginLogin", FORK: "fork", SET_WEBRTC: "setWebRTC",
  RETRY_PROTECTION: "retryProtection", PROTECTION_STATUS: "protectionStatus",
  FORGET_ERROR: "forgetError", LOG: "log",
} as const;
export const BackgroundData = {
  CONNECTION_STATE: "connectionState", STATE: "state", USER: "user",
  PM_USER: "pmUser", LOCALE: "locale",
} as const;
type Values<T> = T[keyof T];
export type SettingChange = Values<typeof SettingChange>;
export type BackgroundMessage = SettingChange | Values<typeof StateChange> |
  Values<typeof PermissionGrant> | Values<typeof BackgroundAction> | Values<typeof BackgroundData>;
