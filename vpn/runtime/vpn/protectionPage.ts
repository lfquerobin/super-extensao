import {
	connectionLifecycle,
	getConnectionSnapshot,
	getCurrentState,
	requestConnectionRecovery,
} from "../state";
import { networkGuard } from "./networkGuard";
import { blockedReason } from "../../engine/diagnostics";

export async function getProtectionStatus() {
	const generation = connectionLifecycle.capture();
	const snapshot = await getConnectionSnapshot();
	const guard = await networkGuard.status();
	if (!connectionLifecycle.isCurrent(generation))
		throw new Error("VpnOperationCancelled");
	const current = getCurrentState();
	const active = current.name === "on";
	const status = guard.blocked
		? "blocked"
		: snapshot.state.state === "connected" && guard.armed
			? "connected"
			: !active && !guard.armed
				? "released"
				: "unconfirmed";
	return {
		status,
		retryAvailable: active && guard.blocked,
		signedIn: snapshot.signedIn,
		reason: blockedReason(current.data?.error),
	};
}
export async function retryProtection(mode?: "fastest") {
	// Never reconstruct an old intent after explicit disconnect/logout.
	if (getCurrentState().name !== "on")
		throw new Error("VpnRecoveryUnavailable");
	if (mode === "fastest") {
		const status = await getProtectionStatus();
		if (!status.retryAvailable || !status.signedIn) return status;
	}
	await requestConnectionRecovery(mode);
	return getProtectionStatus();
}
