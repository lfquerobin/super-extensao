"use background";
import {
	createFixedConfig,
	createPacScript,
} from "../../engine/routing";
import { setWebRTCState } from "../webrtc/setWebRTCState";
import { WebRTCState } from "../webrtc/state";
import { preventLeak } from "../webrtc/preventLeak";
import { setupHandleProxyRequest } from "./setupHandleProxyRequest";
import {
	clearAuthInterceptor,
	initAuthInterceptor,
} from "../vpn/initAuthInterceptor";
import {
	apiDomainsExclusion,
	excludeApiFromProxy,
	proxyLocalNetworkExclusion,
	scheme,
} from "../config";
import type { ProxyServer, SplitTunnelingConfig } from "../vpn/ConnectionState";

type Fixed = ReturnType<typeof createFixedConfig> & { rules: {includeOnly?:string[]} };

// Browser/auth/WebRTC adapters; the controller owns ordering and confirmation.
import { chromiumPrediction } from "../../engine/chromium-prediction";
import { networkGuard } from "../vpn/networkGuard";
import { ProxyController } from "../../engine/controller";
import { chromiumProxy } from "../../engine/chromium";
let controller: ProxyController | undefined;
const getController = () =>
	controller ||
	(controller = new ProxyController({
		...chromiumProxy(chrome),
		async clear() {
			if ((await networkGuard.status()).armed) await networkGuard.block();
			await chromiumProxy(chrome).clear();
		},
		prepare() {
			if (!setupHandleProxyRequest()) throw new Error("VpnProxyUnavailable");
		},
		protect: async () => {
			await chromiumPrediction(chrome).protect();
			await preventLeak(true);
		},
		restore: async () => {
			await setWebRTCState(WebRTCState.CLEAR);
			await chromiumPrediction(chrome).restore();
		},
		attachAuth: () => initAuthInterceptor(),
		detachAuth: () => clearAuthInterceptor(),
		flush: async () => {
			await browser?.webRequest?.handlerBehaviorChanged?.();
		},
	}));

export const invalidateProxyOperations = () => controller?.invalidate();
export const hasProxy = (): Promise<boolean> => getController().isApplied();
export function getPacScript(config: Fixed) {
	return createPacScript(config, proxyLocalNetworkExclusion);
}

export function getFixedServerConfig(host:string, port:number, split:SplitTunnelingConfig = {}):Fixed {
	return createFixedConfig(host,port,split,{
		localExclusions:proxyLocalNetworkExclusion,
		apiExclusions:apiDomainsExclusion,
		excludeApi:excludeApiFromProxy, scheme,
	});
}

function policy(server: ProxyServer, split = server.splitTunneling) {
	const config = getFixedServerConfig(server.proxyHost,server.proxyPort,split);
	return config.rules.includeOnly ? getPacScript(config) : config;
}

export function proxyToServer(server: ProxyServer, split:SplitTunnelingConfig, valid:()=>boolean) {
	return getController().apply(policy(server,split),valid);
}

export function adoptProxy(server:ProxyServer, valid:()=>boolean) {
	return getController().adopt(policy(server),valid);
}

export const setProxyToWaiterHost = async (
	guard: () => boolean = () => true,
): Promise<boolean> =>
	getController().apply(getFixedServerConfig("localhost", 9), guard);

export const clearProxy = (): Promise<boolean> => getController().disconnect();
