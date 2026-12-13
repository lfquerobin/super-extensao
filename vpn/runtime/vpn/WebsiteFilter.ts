export enum SplitTunnelingMode {
  Exclude = "exclude",
  Include = "include",
}

export type WebsiteFilter = {domain: string; withSubDomains: boolean; mode?: SplitTunnelingMode};
export type StoredWebsiteFilterList = {
  mode?: SplitTunnelingMode;
  value: WebsiteFilter[];
  blockDirectOnFailure?: boolean;
  enabled?: boolean;
};
