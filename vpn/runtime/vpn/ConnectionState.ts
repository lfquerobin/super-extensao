import type { ApiError } from "../api";
import type { Credentials } from "../account/credentials/Credentials";
import type { SettingChange } from "../messaging/MessageType";
import type { SplitTunnelingMode } from "./WebsiteFilter";

export type SplitTunnelingConfig = {mode?: SplitTunnelingMode; filteredDomains?: string[]};
export type ProxyServer = {
  id: string | number;
  name: string;
  proxyHost: string;
  proxyPort: number;
  secureCore?: boolean;
  entryCountry?: string;
  exitCountry: string;
  exitCity?: string | null;
  exitEnglishCity?: string | null;
  exitIp: string;
  splitTunneling?: SplitTunnelingConfig;
};
export type ErrorDump = {message:string; stack?:string};
export interface ConnectionState {
  initializedAt: number;
  name: string;
  proxyEnabled?: boolean;
  data: {
    server?: ProxyServer;
    blocked?: boolean;
    starting?: boolean;
    error?: ApiError | Error | ErrorDump;
    credsData?: Pick<Credentials, 'Username' | 'Password'>;
    credsTry?: number;
  };
  setOption?(key: SettingChange, config: SplitTunnelingConfig): Promise<void>;
  refreshState?(): Promise<void>;
  checkConnectingState?(time: number): void;
  connectCurrentServer?(): Promise<boolean>;
  setCredentials?(credentials?: Credentials): void;
}
