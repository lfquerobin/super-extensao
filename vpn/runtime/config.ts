// Proton account API compatibility. This ID scopes fork messages only.
export const appId = "jplgfhpmjnbigmhklmmbgecoobifkmpa";
export const appVersion = "1.3.6";
export const getFullAppVersion = () => "browser-vpn@" + appVersion;
export const baseDomainURL = "https://account.proton.me";
export const baseAPIURL = baseDomainURL + "/api/";
export const apiDomainsExclusion = [new URL(baseDomainURL).hostname];
export const routes = ["vpn/v1/logicals/lookup/{name}"];
export const tokenDuration = 1200;
export const requestMaxAge = tokenDuration / 4;
export const incompatibleSoftware = [
  "ANSES", "Bitdefender", "eblocker.org", "ESET Endpoint Security",
  "Kaspersky", "McAfee", "opendns.com", "Sophos", "Zscaler",
];

export const scheme = "https";
export const proxyPort = 4443;
export const proxySecureCorePort = 443;
export const proxyHost = null;
export const singleProxyPort = false;
export const excludeApiFromProxy = true;
export const proxyLocalNetworkExclusion = [
  "localhost", "127.0.0.1", "127.0.0.0/8", "127.0.0.1:80",
  "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "[::1]", "<local>",
];

export const lastChoicesMemoryLimit = 5;
export const torEnabled = false;
export const splitTunnelingEnabled = true;
export const secureCoreEnabled = true;
export const autoConnectEnabled = true;
