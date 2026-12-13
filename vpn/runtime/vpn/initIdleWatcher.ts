import { resumeConnectionAfterIdle } from "../state";
import { setCurrentIdleState } from "../tools/idle";
import { getGlobalBrowser } from "../tools/getGlobalBrowser";
import { triggerPromise } from "../tools/triggerPromise";

export const initIdleWatcher = (): void => {
	getGlobalBrowser().idle.onStateChanged.addListener((newState) => {
		if (setCurrentIdleState(newState) === false || newState !== "active") return;
		triggerPromise(resumeConnectionAfterIdle());
	});
};
