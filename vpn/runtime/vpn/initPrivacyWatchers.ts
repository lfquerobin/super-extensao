import { checkProxyConnection, privacyFault, getCurrentStateIfDefined } from "../state";
import { WebRTCState } from "../webrtc/state";
import { predictionIsProtected } from "../../engine/chromium-prediction";
import { observeProbeError } from "../../engine/diagnostics";
let initialized = false;
export function initPrivacyWatchers(): void {
	if (initialized) return;
	initialized = true;
	chrome.webRequest?.onErrorOccurred?.addListener(
		(details) => {
			if (details.method === "HEAD")
				observeProbeError(details, "chrome-extension://" + chrome.runtime.id);
			if (
				/^net::ERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|MANDATORY_PROXY_CONFIGURATION_FAILED|INTERNET_DISCONNECTED|NETWORK_CHANGED|NETWORK_IO_SUSPENDED)$/.test(
					details.error,
				)
			)
				checkProxyConnection(details.url, details.timeStamp);
		},
		{ urls: ["<all_urls>"] },
	);
	chrome.privacy?.network?.networkPredictionEnabled?.onChange.addListener(
		(details) => {
			if (
				getCurrentStateIfDefined()?.name === "on" &&
				!predictionIsProtected(details)
			)
				privacyFault();
		},
	);
	chrome.proxy?.onProxyError?.addListener((details) => {
		// A nonfatal error can fall back to DIRECT, so block immediately.
		if (details.fatal === false) privacyFault();
		else checkProxyConnection();
	});
	chrome.privacy?.network?.webRTCIPHandlingPolicy?.onChange.addListener(
		(details) => {
			if (
				details.levelOfControl === "controlled_by_this_extension" &&
				details.value === WebRTCState.DISABLED
			)
				return;
			if (getCurrentStateIfDefined()?.name === "on") privacyFault();
		},
	);
}
