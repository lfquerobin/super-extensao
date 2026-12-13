import type { Endpoint } from "../../engine/selection";

export type Server = Endpoint & {
  Label?: string | null;
  Status: number;
  ExitIP: string;
};
