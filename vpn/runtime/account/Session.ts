import type { SessionRecord } from "../../engine/session";

export type Session = SessionRecord & {
  selectorTime?: number;
  selector?: string;
  tabOpened?: boolean;
  code?: string;
  redirectURI?: string;
  persistent?: boolean;
  partnerId?: string;
};
