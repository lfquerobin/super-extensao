import { storage } from "./tools/storage";
import { bestCandidate, filterByChoice } from "../engine/selection";
import { verifyTunnel } from "../engine/tunnel-probe";
import { createConnectionDiagnostics } from "../engine/diagnostics";
import { usesVpn } from "../engine/routing";
import { bootstrapNetworkGuard, canKeepNetworkAllowance, networkGuard } from "./vpn/networkGuard";
import { chromiumPrediction } from "../engine/chromium-prediction";
import { chromiumPrivacy } from "../engine/chromium-privacy";
import { WebRTCState } from "./webrtc/state";
import { emitPrivacyWarning } from "./notifications/privacyWarning";
import { assertServerAccess } from "./vpn/assertServerAccess";
import type {
	ConnectionState,
	ErrorDump,
	ProxyServer,
	SplitTunnelingConfig,
} from "./vpn/ConnectionState";
import {
	type ApiError,
	fetchApi,
	isNetworkError,
} from "./api";
import { forgetCredentials } from "./account/credentials/removeCredentials";
import {
	cancelNextCredentialFetch,
	getCredentials,
	loadCachedCredentials,
	loadCredentials,
} from "./account/credentials/getConnectionCredentials";
import type { Credentials } from "./account/credentials/Credentials";
import { getCountryAndCoordinates } from "./account/getLocation";
import {
	adoptProxy,
	clearProxy,
	hasProxy,
	proxyToServer,
	getFixedServerConfig,
	invalidateProxyOperations,
	setProxyToWaiterHost,
} from "./tools/proxy";
import {
	ConnectionMachine,
	type MachineState,
	type ConnectionPhase,
} from "../engine/state";
import { connectionView, requiresSignIn } from "../engine/presentation";
import {
	proxyHost,
	proxyPort,
	proxySecureCorePort,
	singleProxyPort,
} from "./config";
import { isPending, markAsPending } from "./tools/proxyAuth";
import type { Logical } from "./vpn/Logical";
import {
	forgetLogicals,
	getSortedLogicals,
	isLogicalUp,
	shouldStayOnLogical,
} from "./vpn/getLogicals";
import { vpnText } from "./tools/translate";
import { Feature } from "./vpn/Feature";
import { SplitTunneling } from "./vpn/features/SplitTunneling";
import { SecureCore } from "./vpn/features/SecureCore";
import { AutoConnect } from "./vpn/features/AutoConnect";
import { emitNotification } from "./notifications/emitNotification";
import { triggerPromise } from "./tools/triggerPromise";
import { readSession } from "./account/readSession";
import { sessionStore } from "./account/sessionStore";
import { loginFlow } from "./account/loginFlow";
import { forgetLastChoice, getLastChoice } from "./vpn/lastChoice";
import { getUser } from "./account/user/getUser";
import { getUserMaxTier } from "./account/user/getUserMaxTier";
import { forgetUser } from "./account/user/forgetUser";
import { notifyStateChange } from "./tools/notifyStateChange";
import { restoreChoice } from "../engine/selection";
import { getErrorAsString } from "./tools/getErrorMessage";
import { connectedServer } from "./vpn/connectedServer";
import type { Server } from "./vpn/Server";
import { SettingChange } from "./messaging/MessageType";
import { getSplitTunnelingConfig } from "./vpn/getSplitTunnelingConfig";
import { pickServerInLogical } from "./vpn/pickServerInLogical";
import { getSecureCorePredicate } from "./vpn/getSecureCorePredicate";
import {
	getActivityCheckInterval,
	getLogicalCheckUpRefreshInterval,
} from "./intervals";
import { handleError } from "./tools/failures";
import { updateLastActivityTime } from "./tools/activity";
import { mayReplaceCredentials } from "./account/credentials/mayReplaceCredentials";

// The adapter supplies Proton protocol, authentication and server-selection ports.
// All connection intent, transitions, startup and recovery live in vpn/engine/state.
let currentState: ConnectionState;
function present(
	phase: ConnectionPhase,
	state: MachineState<ProxyServer>,
): void {
	const error = (
		state.data.blocked &&
		!(state.data.error as Error)?.message?.match(/^Vpn(TrafficGuard|ConnectionTimedOut)/)
			? new Error("VpnTrafficBlocked")
			: state.data.error
	) as ApiError | Error | ErrorDump | undefined;
	const server = state.data.server;
	notifyStateChange(phase, { server, error: requiresSignIn(error) ? {message: "VpnSessionUnavailable"} : error });
	const revision = connectionLifecycle.capture();
	if (phase !== "connected" && !state.data.blocked)
		void networkGuard
			.status()
			.then((safety) => {
				if (
					safety.blocked &&
					machine.peek() === state &&
					connectionLifecycle.isCurrent(revision)
				)
					notifyStateChange(phase, {
						server,
						error: { message: "VpnTrafficBlocked" },
					});
			})
			.catch(() => {});
}

async function probeServer(
	server: ProxyServer,
	current: () => boolean,
): Promise<void> {
	// Catalog/API failures do not prove that a working proxy has failed.
	let stay: boolean;
	try {
		const {country, coordinates} = await getCountryAndCoordinates();
		if (!current()) return;
		stay = await shouldStayOnLogical(server.id, country, coordinates);
	} catch (error) {
		handleError(error);
		return;
	}
	if (current() && !stay) await machine.verifyConnection();
}

async function recoverFastest(server: ProxyServer, current: () => boolean, failed: readonly ProxyServer[] = [server]): Promise<ProxyServer | undefined> {
	if (!current()) return;
	// The catalog is scoped to the cached account and plan.
	const user = await getUser();
	if (!current() || !user) return;
	const [logicals, {country, coordinates}] = await Promise.all([
		getSortedLogicals(), getCountryAndCoordinates(),
	]);
	if (!current()) return;
	const tier = getUserMaxTier(user);
	const failedIds = new Set(failed.map(item => String(item.id)));
	const candidates = filterByChoice(logicals, {
		requiredFeatures: server.secureCore ? Feature.SECURE_CORE : 0,
		excludedFeatures: server.secureCore ? 0 : Feature.SECURE_CORE,
	}).filter(item => item.Tier >= 0 && !failedIds.has(String(item.ID)));
	const endpoints = new Map<Logical, Server>();
	const logical = bestCandidate(candidates, tier, item => {
		if (!isLogicalUp(item, country, coordinates)) return false;
		const endpoint = pickServerInLogical(item);
		if (!endpoint?.Domain) return false;
		endpoints.set(item, endpoint);
		return true;
	});
	if (!logical || !current()) return;
	assertServerAccess(user, logical);
	return proxyServerFor(logical, endpoints.get(logical)!, server.splitTunneling);
}

async function verifyProxy(server: ProxyServer, current: () => boolean): Promise<void> {
	if (!current()) return;
	if (!(await hasProxy())) throw new Error("VpnProxyNotApplied");
	if (!current()) return;
	const policy = getFixedServerConfig(server.proxyHost, server.proxyPort, server.splitTunneling).rules;
	if (!usesVpn("https://protonvpn.com/", policy)) throw new Error("VpnTrafficGuardProbeBypassed");
	if (!(await verifyTunnel(fetch, current)) && current()) throw new Error("VpnTunnelVerificationFailed");
}

const diagnostics = createConnectionDiagnostics(entry => console.warn("[Super VPN]", entry));
(globalThis as typeof globalThis & { getVpnDiagnostics?: () => unknown }).getVpnDiagnostics =
	() => diagnostics.read();
const machine = new ConnectionMachine<ProxyServer, Credentials>({
	wakeAfterFailure(deadline, resume) {
		// The regular alarm covers worker suspension. While the worker is
		// running, retry as soon as the cooldown expires.
		const timer = setTimeout(resume, Math.max(0, deadline - Date.now()));
		return () => clearTimeout(timer);
	},
	diagnostic: (stage, outcome, error) => diagnostics.record(stage, outcome, error),
	readServer: async () => (await connectedServer.get())?.value,
	async restoreProxy(server, current) {
		try {
			if (server && current() && await canKeepNetworkAllowance()) {
				const [cached, prediction, rtc] = await Promise.all([
					loadCachedCredentials(), chromiumPrediction(chrome).isProtected(), chromiumPrivacy(chrome).read(),
				]);
				if (current() && cached.credentials && (cached.time || 0) > Date.now() && prediction &&
					rtc.levelOfControl === "controlled_by_this_extension" && rtc.value === WebRTCState.DISABLED &&
					await adoptProxy(server, current) && current()) {
					// Privacy settings can change while the controller is still waking up.
					const [proxy, allowed, protectedPrediction, latestRtc] = await Promise.all([
						hasProxy(), canKeepNetworkAllowance(), chromiumPrediction(chrome).isProtected(), chromiumPrivacy(chrome).read(),
					]);
					if (current() && (cached.time || 0) > Date.now() && proxy && allowed && protectedPrediction &&
						latestRtc.levelOfControl === "controlled_by_this_extension" && latestRtc.value === WebRTCState.DISABLED) {
						return { Username: cached.credentials.Username, Password: cached.credentials.Password };
					}
				}
			}
		} catch (error) { handleError(error); }
		if (!current()) return undefined;
		try {
			await bootstrapNetworkGuard();
			if (server && current()) {
				if (!(await networkGuard.status()).blocked) await networkGuard.block();
				if (current()) await setProxyToWaiterHost(current);
			}
			if (current() && (await networkGuard.status()).blocked) emitPrivacyWarning();
		} catch (error) {
			handleError(error);
			if (current()) emitPrivacyWarning();
		}
		return undefined;
	},
	saveServer: (server) => connectedServer.setValue(server),
	async signedIn() {
		const session = await readSession();
		return Boolean(session.uid && session.refreshToken);
	},
	autoConnect: () => checkAutoConnect(),
	invalidate: () => invalidateProxyOperations(),
	cancelCredentials: () => cancelNextCredentialFetch(),
	loadCredentials: () => loadCredentials(),
	getCredentials: () => getCredentials(true),
	credentialsValid: async () =>
		((await loadCachedCredentials())?.time || 0) >= Date.now(),
	mayReplace: (previous, next) => mayReplaceCredentials(previous, next),
	apply: (server, current) =>
		proxyToServer(server, server.splitTunneling || {}, current),
	hold: () => networkGuard.block(),
	resume: async (current) => {
		const server = machine.peek()?.data.server;
		if (!server) return false;
		await verifyProxy(server, current);
		return networkGuard.open(
			async () => current() && (await hasProxy()) && current(),
		);
	},
	privacyWarning: () => emitPrivacyWarning(),
	hasProxy: () => hasProxy(),
	clearProxy: () => clearProxy(),
	verify: verifyProxy,
	async recoverServer(server, current, failed) {
		try {
			if ((await storage.getItem<{value: boolean}>("reconnect-fastest"))?.value === true)
				return await recoverFastest(server, current, failed);
		} catch (error) {
			handleError(error);
		}
		return undefined;
	},
	probe: probeServer,
	probeInterval: () => getLogicalCheckUpRefreshInterval(),
	activity: () => updateLastActivityTime(),
	activityInterval: () => getActivityCheckInterval(),
	isNetworkError: (error) =>
		isNetworkError(error) || (error as ApiError)?.Code === -1,
	networkWarning: () => ({
		httpStatus: -1,
		Code: -1,
		Warning: true,
		Error: vpnText("offline"),
	}),
	error: (code) =>
		new Error(
			code === "missing-server"
				? vpnText("noServer")
				: code === "timeout"
					? "VpnConnectionTimedOut"
					: vpnText("permissions"),
		),
	changed(state) {
		currentState = Object.assign(state, {
			refreshState: () =>
				machine.peek() === state ? machine.refresh() : Promise.resolve(),
			connectCurrentServer: () =>
				machine.peek() === state
					? machine.connectCurrentServer()
					: Promise.resolve(false),
			setCredentials: (credentials: Credentials | undefined) => {
				if (machine.peek() === state) machine.setCredentials(credentials);
			},
			checkConnectingState: () => {
				if (machine.peek() === state) machine.checkConnectingState();
			},
			setOption: async (type: SettingChange, data: SplitTunnelingConfig) => {
				if (machine.peek() === state && type === SettingChange.BYPASS_LIST)
					await machine.reconfigure((server) => ({
						...server,
						splitTunneling: data,
					}));
			},
		}) as ConnectionState;
	},
	present,
	connected(server, notify) {
		if (notify) {
			const name = server.name,
				city = server.exitCity;
			emitNotification(
				"connected-server",
				city
					? vpnText("connected", name + " (" + city + ")")
					: vpnText("connected", name),
			);
		}
	},
	disconnected(error) {
		emitNotification(
			"connected-server",
			error ? getErrorAsString(error) : vpnText("disconnected"),
		);
	},
	failed: (error) => handleError(error),
});
export const connectionLifecycle = machine.lifecycle;
export const isProxyKnownHost = (host: string): boolean =>
	currentState?.name === "on" && host === currentState.data.server?.proxyHost;

export function getAuthCredentials(secret: Credentials, request: chrome.webRequest.OnAuthRequiredDetails) {
	const server = currentState?.data.server;
	if (!request.isProxy || !server || !isProxyKnownHost(request.challenger.host) ||
		request.challenger.port !== server.proxyPort || isPending(request) ||
		!secret.Username || !secret.Password) return undefined;
	markAsPending(request);
	return {authCredentials: {username: secret.Username, password: secret.Password}};
}

export function logIn(): void {
	machine.logIn();
}
export function logOut(deleteSession: boolean) {
	if (machine.peek()?.name === "on") {
		triggerPromise(networkGuard.block());
		emitPrivacyWarning();
	}
	machine.logOut();
	triggerPromise(loginFlow.invalidate());
	// Invalidate refresh synchronously, before the next login can save a session.
	const previousSession = sessionStore.clear();
	forgetUser();
	forgetCredentials();
	forgetLogicals();
	triggerPromise(forgetLastChoice());
	// Retire the obsolete per-account policy alongside the old session.
	triggerPromise(storage.removeItem("client-config"));
	triggerPromise(
		previousSession.then((session) => {
			if (deleteSession && session?.uid)
				return fetchApi("auth", { method: "DELETE" }, undefined, session);
			return undefined;
		}),
	);

	emitNotification("logged-out", vpnText("signedOut"));
}

export function disconnect(
	error?: ApiError | Error | ErrorDump,
): Promise<void> {
	if (error && machine.peek()?.name === "on") {
		machine.networkFailed(error, error);
		return Promise.resolve();
	}
	machine.disconnect(error);
	const current = connectionLifecycle.guard();
	return clearProxy()
		.then(() => networkGuard.disarm(current))
		.then(() => {
			if (current()) notifyStateChange(machine.peek()?.name === "loggedout" ? "logged-out" : "disconnected");
		});
}
export function privacyFault(): void {
	if (machine.peek()?.name === "on")
		machine.networkFailed(
			new Error("VpnTrafficBlocked"),
			new Error("VpnTrafficBlocked"),
		);
}

export function checkProxyConnection(url?: string, timeStamp?: number): void {
	const state = machine.peek();
	const server = state?.data.server;
	if (!state?.proxyEnabled || !server || (timeStamp !== undefined && timeStamp < state.initializedAt)) return;
	if (url !== undefined) {
		const policy = getFixedServerConfig(server.proxyHost, server.proxyPort, server.splitTunneling).rules;
		if (!usesVpn(url, policy)) return;
	}
	void machine.verifyConnection();
}

export function connect(data: ConnectionState["data"]): Promise<void> {
	if ((globalThis as any).SuperModuleHost && !(globalThis as any).SuperModuleHost.isEnabled('vpn')) return Promise.reject(new Error('ModuleDisabled'));
  return machine.connect(data);
}
export function connectAfter(
	data: ConnectionState["data"],
	previousName?: string,
): Promise<void> {
	if ((globalThis as any).SuperModuleHost && !(globalThis as any).SuperModuleHost.isEnabled('vpn')) return Promise.reject(new Error('ModuleDisabled'));
  return machine.connect(data, previousName);
}
export function isLoggedIn(): boolean {
	return !!currentState && currentState.name !== "loggedout";
}
export function isCurrentStateConnected(): boolean {
	return currentState?.name === "on" && !!currentState.proxyEnabled;
}
export function getCurrentStateIfDefined(): ConnectionState | undefined {
	return currentState;
}
export function getCurrentState(): ConnectionState {
	machine.get();
	return currentState;
}
export async function resumeConnectionAfterIdle(): Promise<void> {
	await waitForReadyState();
	await machine.resumeFromIdle();
}
export function waitForReadyState(): Promise<void> {
	return machine.ready();
}
export function reportNetworkFailure(error: unknown, warning?: ApiError): void {
	machine.networkFailed(error, warning);
}
export async function requestConnectionRecovery(mode?: "fastest"): Promise<void> {
	if (mode !== "fastest") return machine.retryConnection();

	const state = getCurrentState();
	const server = state.data.server;
	const isCurrent = connectionLifecycle.guard();
	const stillRecovering = () => isCurrent() && !state.proxyEnabled;
	if (state.name !== "on" || !server || !stillRecovering()) return;

	const alternative = await recoverFastest(server, stillRecovering);
	if (!stillRecovering()) return;
	if (!alternative) throw new Error("VpnNoRecoveryServer");

	await machine.connect({server: alternative}, server.name);
}

export async function connectLogical(
	logical: Logical,
	server: Server,
	splitTunneling?: SplitTunnelingConfig,
): Promise<void> {
	const generation = connectionLifecycle.advance();
	invalidateProxyOperations();
	const user = await getUser();
	if (!connectionLifecycle.isCurrent(generation)) return;
	assertServerAccess(user, logical);
	await connect({server: proxyServerFor(logical, server, splitTunneling)});
}


function proxyServerFor(node: Logical, endpoint: Server, splitTunneling?: SplitTunnelingConfig): ProxyServer {
  const secureCore = Boolean(node.Features & Feature.SECURE_CORE);
  const offset = !singleProxyPort && /^\d+$/.test(endpoint.Label || "") ? Number(endpoint.Label) : 0;
  const port = secureCore ? proxySecureCorePort || proxyPort : proxyPort + offset;
  return {
    proxyHost: proxyHost || endpoint.Domain, proxyPort:port, secureCore, splitTunneling,
    exitIp:endpoint.ExitIP, exitEnglishCity:node.City,
    exitCity:node.Translations?.City || node.City,
    entryCountry:node.EntryCountry, exitCountry:node.ExitCountry,
    name:node.Name, id:node.ID,
  };
}

export async function checkAutoConnect(): Promise<void> {
  const host = (globalThis as any).SuperModuleHost;
  if (host && !host.isEnabled("vpn")) return;
  const valid = connectionLifecycle.guard();
  const user = await getUser();
  if (!valid() || !user) return;
  const [choice, preference] = await Promise.all([
    getLastChoice(), AutoConnect.create().then(setting => setting.getConfig()),
  ]);
  if (!valid() || !choice?.connected || !preference.value) return;
  const [list, core, rules, position] = await Promise.all([
    getSortedLogicals(), SecureCore.create().then(setting => setting.getConfig()),
    SplitTunneling.create().then(setting => setting.getConfig()), getCountryAndCoordinates(),
  ]);
  if (!valid() || !(await readSession()).uid || !valid()) return;
  const tier = getUserMaxTier(user);
  const eligible = list.filter(getSecureCorePredicate(tier, core));
  const node = restoreChoice(eligible, choice, tier,
    item => isLogicalUp(item, position.country, position.coordinates));
  if (!node) return;
  const endpoint = pickServerInLogical(node);
  if (endpoint?.Domain) await connectLogical(node, endpoint, getSplitTunnelingConfig(tier, rules));
}

/** Live presentation state; reading it never reconnects or reloads the server list. */
export async function getConnectionSnapshot() {
	await waitForReadyState();
	const initial = getCurrentState();
	const generation = connectionLifecycle.capture();
	const applied =
		initial.name === "on" && !!initial.proxyEnabled && (await hasProxy());
	const safety = await networkGuard.status();
	const current = getCurrentState();
	const confirmed =
		initial === current &&
		connectionLifecycle.isCurrent(generation) &&
		applied &&
		!safety.blocked &&
		!current.data.blocked;
	return connectionView(
		current as unknown as Parameters<typeof connectionView>[0],
		confirmed,
		safety.blocked &&
			!(current.data.error as Error)?.message?.match(/^Vpn(TrafficGuard|ConnectionTimedOut)/)
			? "VpnTrafficBlocked"
			: current.data.error
				? getErrorAsString(current.data.error)
				: undefined,
	);
}
