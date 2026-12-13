import { getRuntime } from "./tools/getRuntime";
import { relayMessagesToExtension } from "./tools/relayMessagesToExtension";

// An existing account page may be injected again when the module is enabled.
const accountHosts = new Set(["https://account.proton.me", "https://account.protonvpn.com"]);
const page = window as Window & { superVpnRelayInstalled?: boolean };
if (accountHosts.has(page.location.origin) && !page.superVpnRelayInstalled) {
  relayMessagesToExtension(page, getRuntime());
  page.superVpnRelayInstalled = true;
  page.addEventListener("super-extension:vpn-disabled", () => {
    delete page.superVpnRelayInstalled;
  }, {once:true});
}
