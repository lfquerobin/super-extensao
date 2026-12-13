import {maintainConnectionCredentials} from '../account/credentials/getConnectionCredentials';
import {getCurrentState, resumeConnectionAfterIdle, waitForReadyState} from '../state';
import {updateLocation} from './updateLocation';
import {updateLogicalLoad} from './updateLogicalLoad';
import {handleError} from '../tools/failures';
import {RecoveryLoop} from '../../engine/recovery';

const recoveryAlarm = 'superVpn:recovery';
const recovery = new RecoveryLoop({
	listen(wake) {
		chrome.alarms.onAlarm.addListener((alarm) => {
			if (alarm.name !== recoveryAlarm) return;
			// A suspended machine can wake without an idle-state transition.
			if (Date.now() - alarm.scheduledTime >= 15_000)
				void resumeConnectionAfterIdle().catch(handleError);
			else wake();
		});
	},
	arm: async () => {
		if (!(await chrome.alarms.get(recoveryAlarm)))
			await chrome.alarms.create(recoveryAlarm, {periodInMinutes: 0.5});
	},
	async recover() {
		await waitForReadyState();
		await getCurrentState().refreshState?.();
		await maintainConnectionCredentials().catch(handleError);
	},
	failed: (error) => handleError(error),
});
// Register synchronously each time the service worker starts, before async boot.
export const initStateRecovery = () => recovery.start();

export const initState = async () => {
	// getCurrentState performs the one-time restore. A second recovery based on a
	// saved server could otherwise override a disconnect issued during startup.
	await waitForReadyState();
	await recovery.wake();
	updateLocation();
	updateLogicalLoad();
};
